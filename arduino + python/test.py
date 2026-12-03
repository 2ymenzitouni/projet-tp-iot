
import cv2
import serial
import time
from ultralytics import YOLO

# =================================
# CONFIGURATION
# =================================

MODEL_PATH = "best.pt"

CAMERA_INDEX = 1
SERIAL_PORT = "COM5"
BAUD_RATE = 115200

CONFIDENCE = 0.50

HEALTHY_LABELS = {
    "healthy",
    "tomato healthy"
}

# MQ-2 THRESHOLDS
GAS_ON_THRESHOLD = 1800
GAS_OFF_THRESHOLD = 1600

# =================================
# SENSOR DATA
# =================================

temperature = None
humidity = None

gas_value = None
gas_status = "WAITING..."

# =================================
# LOAD YOLO
# =================================

model = YOLO(MODEL_PATH)

print("YOLOv8 model loaded successfully!")

# =================================
# CONNECT ESP32
# =================================

try:

    esp32 = serial.Serial(
        SERIAL_PORT,
        BAUD_RATE,
        timeout=0.1,
        write_timeout=1
    )

    time.sleep(2)
    esp32.reset_input_buffer()

    print(f"ESP32 connected on {SERIAL_PORT}!")

except serial.SerialException as e:

    print("ESP32 connection error:", e)
    raise SystemExit

# =================================
# OPEN CAMERA
# =================================

camera = cv2.VideoCapture(
    CAMERA_INDEX,
    cv2.CAP_DSHOW
)

if not camera.isOpened():

    print("Cannot open camera!")
    esp32.close()
    raise SystemExit

print("Camera started!")
print("MQ-2 gas monitoring activated.")
print("DHT22 monitoring activated.")
print("YOLO controls LED.")
print("Press Q to quit.")

previous_state = False

# =================================
# MAIN LOOP
# =================================

try:

    while True:

        # -----------------------------
        # 1. RECEIVE ESP32 DATA
        # -----------------------------

        while esp32.in_waiting > 0:

            message = esp32.readline().decode(
                "utf-8",
                errors="ignore"
            ).strip()

            if not message:
                continue

            print("[ESP32]", message)

            # TEMPERATURE
            if "TEMPERATURE:" in message:

                try:

                    value = message.split(
                        "TEMPERATURE:"
                    )[1].split("C")[0].strip()

                    temperature = float(value)

                except (ValueError, IndexError):
                    pass

            # HUMIDITY
            if "HUMIDITY:" in message:

                try:

                    value = message.split(
                        "HUMIDITY:"
                    )[1].split("%")[0].strip()

                    humidity = float(value)

                except (ValueError, IndexError):
                    pass

            # MQ-2 ANALOG VALUE
            if "MQ2:" in message.upper():

                try:

                    value_text = message.upper().split(
                        "VALUE:"
                    )[1].strip()

                    gas_value = int(value_text)

                    # GAS DETECTION WITH HYSTERESIS
                    if gas_status not in ("GAS DETECTED", "NORMAL"):
                        gas_status = "NORMAL"

                    if gas_status == "NORMAL":

                        if gas_value >= GAS_ON_THRESHOLD:
                            gas_status = "GAS DETECTED"

                    elif gas_status == "GAS DETECTED":

                        if gas_value <= GAS_OFF_THRESHOLD:
                            gas_status = "NORMAL"

                except (ValueError, IndexError):
                    print("Invalid MQ-2 reading:", message)

        # -----------------------------
        # 2. CAMERA
        # -----------------------------

        ret, frame = camera.read()

        if not ret:

            print("Camera frame error!")
            break

        # -----------------------------
        # 3. YOLO PREDICTION
        # -----------------------------

        results = model.predict(
            frame,
            conf=CONFIDENCE,
            imgsz=640,
            verbose=False
        )

        annotated_frame = results[0].plot()

        # -----------------------------
        # 4. TOMATO ANOMALY
        # -----------------------------

        anomaly_detected = False

        for box in results[0].boxes:

            class_id = int(box.cls[0])
            class_name = model.names[class_id]

            if class_name.lower().strip() not in HEALTHY_LABELS:

                anomaly_detected = True
                break

        # -----------------------------
        # 5. YOLO CONTROLS LED
        # -----------------------------

        if anomaly_detected != previous_state:

            if anomaly_detected:

                esp32.write(b'1')
                print("ANOMALY DETECTED - LED ON")

            else:

                esp32.write(b'0')
                print("NORMAL - LED OFF")

            previous_state = anomaly_detected

        # -----------------------------
        # 6. TEMPERATURE
        # -----------------------------

        temp_text = (
            f"Temperature: {temperature:.1f} C"
            if temperature is not None
            else "Temperature: Waiting..."
        )

        # -----------------------------
        # 7. HUMIDITY
        # -----------------------------

        humidity_text = (
            f"Humidity: {humidity:.1f} %"
            if humidity is not None
            else "Humidity: Waiting..."
        )

        # -----------------------------
        # 8. GAS VALUE
        # -----------------------------

        if gas_value is not None:

            gas_text = f"MQ-2 Value: {gas_value}"

        else:

            gas_text = "MQ-2 Value: Waiting..."

        # -----------------------------
        # 9. GAS STATUS
        # -----------------------------

        if gas_status == "GAS DETECTED":

            gas_color = (0, 0, 255)

        elif gas_status == "NORMAL":

            gas_color = (0, 255, 0)

        else:

            gas_color = (0, 255, 255)

        gas_status_text = f"Gas Status: {gas_status}"

        # -----------------------------
        # 10. DISPLAY SENSOR DATA
        # -----------------------------

        cv2.putText(
            annotated_frame,
            temp_text,
            (20, 80),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (255, 255, 0),
            2
        )

        cv2.putText(
            annotated_frame,
            humidity_text,
            (20, 110),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (255, 255, 0),
            2
        )

        cv2.putText(
            annotated_frame,
            gas_text,
            (20, 140),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (255, 255, 0),
            2
        )

        cv2.putText(
            annotated_frame,
            gas_status_text,
            (20, 170),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            gas_color,
            2
        )

        # -----------------------------
        # 11. YOLO STATUS
        # -----------------------------

        status = (
            "ANOMALY DETECTED"
            if anomaly_detected
            else "NORMAL"
        )

        color = (
            (0, 0, 255)
            if anomaly_detected
            else (0, 255, 0)
        )

        cv2.putText(
            annotated_frame,
            status,
            (20, 40),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.8,
            color,
            2
        )

        # -----------------------------
        # 12. DISPLAY CAMERA
        # -----------------------------

        cv2.imshow(
            "Greenhouse Monitoring System",
            annotated_frame
        )

        if cv2.waitKey(1) & 0xFF == ord('q'):
            break

# =================================
# CLEANUP
# =================================

finally:

    try:
        esp32.write(b'0')
    except serial.SerialException:
        pass

    camera.release()

    if esp32.is_open:
        esp32.close()

    cv2.destroyAllWindows()

    print("Program stopped!")
