import copy
import logging
import os
import re
import threading
import time
from datetime import datetime
from pathlib import Path

import cv2
import serial
from flask import Flask, Response, abort, jsonify, request, send_from_directory
from ultralytics import YOLO


BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "best.pt"
SERIAL_PORT = os.environ.get("STATION_SERIAL_PORT", "COM5")
BAUD_RATE = int(os.environ.get("STATION_BAUD_RATE", "115200"))
CAMERA_INDEX = int(os.environ.get("STATION_CAMERA_INDEX", "1"))
CONFIDENCE = 0.50
GAS_ON_THRESHOLD = 1800
GAS_OFF_THRESHOLD = 1600
HEALTHY_LABELS = {"healthy", "tomato healthy"}
DIST_DIR = BASE_DIR.parent / "dist"
LOGGER = logging.getLogger("station")

TEMPERATURE_PATTERN = re.compile(r"TEMPERATURE:\s*(-?\d+(?:\.\d+)?)", re.IGNORECASE)
HUMIDITY_PATTERN = re.compile(r"HUMIDITY:\s*(-?\d+(?:\.\d+)?)", re.IGNORECASE)
GAS_PATTERN = re.compile(r"MQ2:\s*(GAS DETECTED|NORMAL)\s*\|\s*VALUE:\s*(\d+)", re.IGNORECASE)
ALLOWED_ORIGINS = {
    "http://127.0.0.1:5000",
    "http://localhost:5000",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
}


def timestamp():
    return datetime.now().astimezone().isoformat(timespec="seconds")


class StationService:
    def __init__(self):
        self.lock = threading.RLock()
        self.stop_event = threading.Event()
        self.thread = None
        self.frame = None
        self.state = {
            "status": "idle",
            "serial_connected": False,
            "camera_connected": False,
            "temperature": None,
            "humidity": None,
            "gas_value": None,
            "gas_status": "WAITING",
            "anomaly": None,
            "led_on": False,
            "detections": [],
            "fps": None,
            "error": None,
            "updated_at": None,
        }

    def snapshot(self):
        with self.lock:
            return copy.deepcopy(self.state)

    def update(self, **values):
        with self.lock:
            self.state.update(values)
            self.state["updated_at"] = timestamp()

    def start(self):
        with self.lock:
            if self.thread and self.thread.is_alive():
                return False
            self.stop_event.clear()
            self.frame = None
            self.state.update({
                "status": "starting",
                "serial_connected": False,
                "camera_connected": False,
                "temperature": None,
                "humidity": None,
                "gas_value": None,
                "gas_status": "WAITING",
                "anomaly": None,
                "led_on": False,
                "detections": [],
                "fps": None,
                "error": None,
                "updated_at": timestamp(),
            })
            self.thread = threading.Thread(target=self._run, name="station-monitor", daemon=True)
            self.thread.start()
            return True

    def stop(self):
        with self.lock:
            running = bool(self.thread and self.thread.is_alive())
            if running:
                self.state["status"] = "stopping"
                self.stop_event.set()
            return running

    def latest_frame(self):
        with self.lock:
            return self.frame

    def _read_serial(self, device):
        while device.in_waiting:
            message = device.readline().decode("utf-8", errors="ignore").strip()
            if not message:
                continue

            updates = {}
            temperature_match = TEMPERATURE_PATTERN.search(message)
            humidity_match = HUMIDITY_PATTERN.search(message)
            gas_match = GAS_PATTERN.search(message)

            if temperature_match:
                updates["temperature"] = float(temperature_match.group(1))
            if humidity_match:
                updates["humidity"] = float(humidity_match.group(1))
            if gas_match:
                updates["gas_status"] = gas_match.group(1).upper()
                updates["gas_value"] = int(gas_match.group(2))
            if "YOLO: ANOMALY DETECTED" in message.upper():
                updates["led_on"] = True
            elif "YOLO: NORMAL" in message.upper():
                updates["led_on"] = False

            if updates:
                self.update(**updates)

    @staticmethod
    def _detections(result, model):
        detections = []
        anomaly = False
        for box in result.boxes:
            class_id = int(box.cls[0].item())
            label = str(model.names[class_id])
            confidence = float(box.conf[0].item())
            detections.append({"label": label, "confidence": round(confidence, 4)})
            if label.lower().strip() not in HEALTHY_LABELS:
                anomaly = True
        return detections, anomaly

    def _run(self):
        device = None
        camera = None
        error_message = None
        previous_anomaly = False

        try:
            if not MODEL_PATH.is_file():
                raise FileNotFoundError(f"YOLO model not found: {MODEL_PATH}")

            model = YOLO(str(MODEL_PATH))
            device = serial.Serial(SERIAL_PORT, BAUD_RATE, timeout=0.1, write_timeout=1)
            time.sleep(2)
            device.reset_input_buffer()

            camera_backend = cv2.CAP_DSHOW if hasattr(cv2, "CAP_DSHOW") else cv2.CAP_ANY
            camera = cv2.VideoCapture(CAMERA_INDEX, camera_backend)
            if not camera.isOpened():
                raise RuntimeError(
                    f"Cannot open camera index {CAMERA_INDEX}. "
                    "Set STATION_CAMERA_INDEX to the correct camera number."
                )

            self.update(
                status="running",
                serial_connected=True,
                camera_connected=True,
                error=None,
            )
            LOGGER.info("Monitoring started on %s with camera %s", SERIAL_PORT, CAMERA_INDEX)

            while not self.stop_event.is_set():
                self._read_serial(device)
                ok, frame = camera.read()
                if not ok:
                    raise RuntimeError("The camera stopped returning frames.")

                started = time.perf_counter()
                result = model.predict(frame, conf=CONFIDENCE, imgsz=640, verbose=False)[0]
                detections, anomaly = self._detections(result, model)

                if anomaly != previous_anomaly:
                    device.write(b"1" if anomaly else b"0")
                    previous_anomaly = anomaly

                annotated = result.plot()
                encoded, jpeg = cv2.imencode(
                    ".jpg",
                    annotated,
                    [int(cv2.IMWRITE_JPEG_QUALITY), 82],
                )
                if encoded:
                    with self.lock:
                        self.frame = jpeg.tobytes()
                        self.state.update({
                            "anomaly": anomaly,
                            "led_on": anomaly,
                            "detections": detections,
                            "fps": round(1 / max(time.perf_counter() - started, 0.001), 1),
                            "updated_at": timestamp(),
                        })

        except Exception as error:
            error_message = str(error)
            LOGGER.exception("Station monitor stopped with an error")
        finally:
            if camera is not None:
                camera.release()
            if device is not None:
                try:
                    if device.is_open:
                        device.write(b"0")
                except serial.SerialException:
                    LOGGER.exception("Unable to turn off the LED during shutdown")
                finally:
                    device.close()

            with self.lock:
                self.frame = None
                self.state["serial_connected"] = False
                self.state["camera_connected"] = False
                self.state["led_on"] = False
                if error_message:
                    self.state["status"] = "error"
                    self.state["error"] = error_message
                else:
                    self.state["status"] = "idle"
                    self.state["error"] = None
                self.state["updated_at"] = timestamp()


service = StationService()
app = Flask(__name__)


@app.before_request
def restrict_local_commands():
    origin = request.headers.get("Origin")
    if request.method == "POST" and origin and origin not in ALLOWED_ORIGINS:
        abort(403)


@app.get("/api/state")
def api_state():
    return jsonify(service.snapshot())


@app.post("/api/start")
def api_start():
    if not service.start():
        return jsonify({"error": "Monitoring is already running."}), 409
    return jsonify(service.snapshot()), 202


@app.post("/api/stop")
def api_stop():
    service.stop()
    return jsonify(service.snapshot())


@app.get("/video_feed")
def video_feed():
    def frames():
        while True:
            frame = service.latest_frame()
            if frame is None:
                time.sleep(0.1)
                continue
            yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + frame + b"\r\n"
            time.sleep(0.04)

    return Response(
        frames(),
        mimetype="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-store"},
    )


@app.get("/")
def frontend_index():
    if (DIST_DIR / "index.html").is_file():
        return send_from_directory(DIST_DIR, "index.html")
    return (
        "React app not built yet. Run `npm run build` in the project root, "
        "or run `npm start` for development.",
        503,
    )


@app.get("/assets/<path:asset_path>")
def frontend_assets(asset_path):
    if not (DIST_DIR / "assets" / asset_path).is_file():
        abort(404)
    return send_from_directory(DIST_DIR / "assets", asset_path)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    app.run(host="127.0.0.1", port=5000, threaded=True, debug=False)
