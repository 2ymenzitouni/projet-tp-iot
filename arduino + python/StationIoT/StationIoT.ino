
#include "DHT.h"

#define BUZZER_PIN 27
#define LED_PIN 13
#define DHT_PIN 26
#define DHT_TYPE DHT22
#define MQ2_PIN 34

// ADJUSTABLE GAS THRESHOLDS
int GAS_ON_THRESHOLD = 1800;
int GAS_OFF_THRESHOLD = 1600;

DHT dht(DHT_PIN, DHT_TYPE);

unsigned long previousDHTMillis = 0;
unsigned long previousGasMillis = 0;

const unsigned long DHT_INTERVAL = 5000;
const unsigned long GAS_INTERVAL = 1000;

bool anomalyState = false;
bool gasDetected = false;

void setup() {

  Serial.begin(115200);

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_PIN, OUTPUT);

  analogReadResolution(12);
  analogSetPinAttenuation(MQ2_PIN, ADC_11db);

  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(LED_PIN, LOW);

  dht.begin();

  Serial.println("GREENHOUSE MONITORING SYSTEM READY");
}

void loop() {

  // -----------------------------
  // 1. YOLO COMMANDS - LED
  // -----------------------------

  while (Serial.available() > 0) {

    char command = Serial.read();

    if (command == '1') {

      anomalyState = true;
      digitalWrite(LED_PIN, HIGH);

      Serial.println("YOLO: ANOMALY DETECTED");

    }

    else if (command == '0') {

      anomalyState = false;
      digitalWrite(LED_PIN, LOW);

      Serial.println("YOLO: NORMAL");
    }
  }

  unsigned long currentMillis = millis();

  // -----------------------------
  // 2. MQ-2 ANALOG GAS DETECTION
  // -----------------------------

  if (currentMillis - previousGasMillis >= GAS_INTERVAL) {

    previousGasMillis = currentMillis;

    int gasValue = analogRead(MQ2_PIN);

    // GAS THRESHOLD
    if (!gasDetected && gasValue >= GAS_ON_THRESHOLD) {

      gasDetected = true;

    }

    else if (gasDetected && gasValue <= GAS_OFF_THRESHOLD) {

      gasDetected = false;

    }

    // BUZZER CONTROL
    digitalWrite(
      BUZZER_PIN,
      gasDetected ? HIGH : LOW
    );

    // SEND DATA TO PYTHON
    Serial.print("MQ2: ");

    if (gasDetected) {

      Serial.print("GAS DETECTED");

    } else {

      Serial.print("NORMAL");

    }

    Serial.print(" | VALUE: ");
    Serial.println(gasValue);
  }

  // -----------------------------
  // 3. DHT22 EVERY 5 SECONDS
  // -----------------------------

  if (currentMillis - previousDHTMillis >= DHT_INTERVAL) {

    previousDHTMillis = currentMillis;

    float temperature = dht.readTemperature();
    float humidity = dht.readHumidity();

    if (!isnan(temperature) && !isnan(humidity)) {

      Serial.print("TEMPERATURE: ");
      Serial.print(temperature);

      Serial.print(" C | HUMIDITY: ");
      Serial.print(humidity);

      Serial.println(" %");

    } else {

      Serial.println("DHT22: SENSOR ERROR");
    }
  }
}
