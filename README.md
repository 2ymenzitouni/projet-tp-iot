# Verdant — Greenhouse Monitor

React dashboard for the ESP32 greenhouse project. The local Python service reads the ESP32 over USB serial, runs the YOLO plant-health model against a USB camera, and sends telemetry plus an annotated camera stream to the dashboard. The dashboard also has a simulated demo mode that works without hardware.

## Run the dashboard in demo mode

Install Node.js 20.19+ or 22.12+, then from the project root run:

```powershell
npm ci
npm start
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). Demo mode is selected by default and uses simulated readings; it does not connect to hardware.

## Run with the ESP32, camera, and YOLO

1. Install Python 3.10–3.13 and create a virtual environment:

   ```powershell
   py -3 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r "arduino + python\requirements.txt"
   ```

2. In Arduino IDE, install the ESP32 board package and the **DHT sensor library** by Adafruit plus **Adafruit Unified Sensor**. Open `arduino + python\StationIoT\StationIoT.ino`, select the correct ESP32 board and COM port, and upload the sketch. Close Arduino IDE's Serial Monitor before starting the Python service.

3. Connect the ESP32 and USB camera to this computer. The defaults are serial port `COM5`, camera index `1`, and baud rate `115200`. If yours differ, set these before launching the backend in PowerShell:

   ```powershell
   $env:STATION_SERIAL_PORT = "COM4"
   $env:STATION_CAMERA_INDEX = "0"
   ```

4. Start the Python service in one terminal:

   ```powershell
   python "arduino + python\backend.py"
   ```

5. Start the React development server in another terminal:

   ```powershell
   npm start
   ```

6. Open [http://127.0.0.1:5173](http://127.0.0.1:5173), switch to **Live**, and click **Start monitoring**. The page shows DHT22 temperature and humidity, raw MQ-2 ADC reading and alert state, YOLO detections and confidence, the annotated camera feed, ESP32/USB camera status, LED state, and gas buzzer state. Click **Stop** before closing the live session.

The Python service is bound to this computer's loopback interface. The live camera and sensor data are served locally. To serve a production build from the Python service instead, run `npm run build`, then start `python "arduino + python\backend.py"` and open [http://127.0.0.1:5000](http://127.0.0.1:5000).

Use `backend.py` for the React dashboard. `test.py` is the original desktop/OpenCV runner; do not run both at once because they would compete for the same serial port and camera.

## Hardware notes

The current sketch uses DHT22 data on GPIO26, MQ-2 analog output on GPIO34, the YOLO-controlled LED on GPIO13, and the gas buzzer on GPIO27. GPIO34 is an ADC input-only pin on the ESP32. Power the MQ-2 module according to its specifications, share ground, and ensure its analog output never exceeds 3.3 V at the ESP32 pin; use a suitable voltage divider if needed.

The gas reading is a raw ADC value, not a calibrated concentration. MQ sensors need warm-up and calibration and this project is not a certified gas detector. Do not use it as a life-safety device.

## Troubleshooting

- **Serial port unavailable:** check `STATION_SERIAL_PORT`; close Arduino Serial Monitor and any other program using that port.
- **Camera unavailable:** close other camera apps and try `STATION_CAMERA_INDEX=0` or `1`.
- **Model unavailable:** keep `best.pt` beside `backend.py` in `arduino + python`.
- **Python packages missing:** activate `.venv` and rerun `python -m pip install -r "arduino + python\requirements.txt"`.
- **Dashboard reports the service is unreachable:** make sure the Python backend is running in its own terminal.
