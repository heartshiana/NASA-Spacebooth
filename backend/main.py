"""
SpaceBooth Hand-Pose Backend
=============================
A small FastAPI service that receives a single camera frame (base64 JPEG)
from the SpaceBooth web app, runs Google's MediaPipe Hands model over it,
and classifies a simple hand pose (open palm, fist, peace sign, thumbs up,
pointing). The web app polls this endpoint while "Gesture Shutter" is
enabled and starts a photo session hands-free when it sees a trigger pose.

This is intentionally a standalone service, not part of the Vercel-hosted
frontend: real-time video + MediaPipe needs a persistent Python process,
which Vercel's serverless functions cannot provide. Deploy this wherever
you like (Render, Railway, Fly.io, your own VM) — see README.md.
"""

import base64
import binascii
from typing import Optional

import cv2
import mediapipe as mp
import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

mp_hands = mp.solutions.hands

app = FastAPI(title="SpaceBooth Hand-Pose Backend", version="1.0.0")

# Wide-open CORS: this API only ever returns a pose label, never anything
# sensitive, and the caller is a static site whose origin isn't known ahead
# of time. Tighten `allow_origins` to your deployed frontend URL if desired.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)


class PoseRequest(BaseModel):
    image: str  # data URL or raw base64 JPEG/PNG


class Hand(BaseModel):
    handedness: str
    pose: str
    score: float


class PoseResponse(BaseModel):
    hands_detected: int
    pose: str
    hands: list[Hand]


def decode_image(data_url: str) -> np.ndarray:
    if "," in data_url and data_url.strip().startswith("data:"):
        data_url = data_url.split(",", 1)[1]
    try:
        raw = base64.b64decode(data_url, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Invalid base64 image data") from exc

    buf = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Could not decode image")
    return img


def finger_extended(landmarks, tip_idx: int, pip_idx: int) -> bool:
    return landmarks[tip_idx].y < landmarks[pip_idx].y


def classify_pose(landmarks, handedness_label: str) -> str:
    """Heuristic single-hand pose classifier from 21 MediaPipe landmarks.

    Landmark reference: 0=wrist, 4=thumb tip, 8=index tip, 12=middle tip,
    16=ring tip, 20=pinky tip (with *_PIP as the joint just below each tip).
    """
    thumb_tip, thumb_ip = landmarks[4], landmarks[3]
    # The thumb moves sideways rather than up/down, and MediaPipe's
    # handedness label is from the subject's own perspective (mirrored
    # relative to a selfie camera), so the comparison direction flips.
    thumb_extended = (
        thumb_tip.x > thumb_ip.x if handedness_label == "Left" else thumb_tip.x < thumb_ip.x
    )
    index_extended = finger_extended(landmarks, 8, 6)
    middle_extended = finger_extended(landmarks, 12, 10)
    ring_extended = finger_extended(landmarks, 16, 14)
    pinky_extended = finger_extended(landmarks, 20, 18)

    extended_count = sum([thumb_extended, index_extended, middle_extended, ring_extended, pinky_extended])

    if index_extended and middle_extended and not ring_extended and not pinky_extended:
        return "peace"
    if thumb_extended and not index_extended and not middle_extended and not ring_extended and not pinky_extended:
        return "thumbs_up"
    if index_extended and not middle_extended and not ring_extended and not pinky_extended and not thumb_extended:
        return "pointing"
    if extended_count >= 4:
        return "open_palm"
    if extended_count == 0:
        return "fist"
    return "unknown"


@app.get("/")
def root():
    return {"service": "spacebooth-hand-pose-backend", "status": "ok"}


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/detect-pose", response_model=PoseResponse)
def detect_pose(req: PoseRequest):
    image_bgr = decode_image(req.image)
    image_rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)

    with mp_hands.Hands(
        static_image_mode=True,
        max_num_hands=2,
        min_detection_confidence=0.6,
        min_tracking_confidence=0.5,
    ) as hands:
        result = hands.process(image_rgb)

    hands_out: list[Hand] = []
    if result.multi_hand_landmarks:
        for landmarks, handedness in zip(result.multi_hand_landmarks, result.multi_handedness):
            label = handedness.classification[0].label
            score = handedness.classification[0].score
            pose = classify_pose(landmarks.landmark, label)
            hands_out.append(Hand(handedness=label, pose=pose, score=score))

    primary_pose = hands_out[0].pose if hands_out else "none"

    return PoseResponse(
        hands_detected=len(hands_out),
        pose=primary_pose,
        hands=hands_out,
    )
