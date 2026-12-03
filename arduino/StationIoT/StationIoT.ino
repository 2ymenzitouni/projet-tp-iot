// ESP32 DevKit (WROOM-32) + DHT11 + DHT21 + MQ-4 + LCD I2C + LED + buzzer.
#include <WiFi.h>
#include <WebServer.h>
#include <DHT.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

const char* ssid = "NOM_DU_WIFI";
const char* password = "MOT_DE_PASSE";
const uint8_t led1Pin = 25, led2Pin = 26, buzzerPin = 27;
const uint8_t gasPin = 34;
const float minTemperature = 15.0, maxTemperature = 35.0;
const float minHumidity = 30.0, maxHumidity = 80.0;
const int gasThreshold = -1; // Remplacer par le seuil ADC mesure apres calibration.
DHT dht11(4, DHT11);
DHT dht21(16, DHT21);
LiquidCrystal_I2C lcd(0x27, 16, 2);
WebServer server(80);
float temperature = NAN, humidity = NAN;
float temperatureDht21 = NAN, humidityDht21 = NAN;
int gasLevel = 0;
bool sensorDataAvailable = false, gasAlert = false, anomalyDetected = false;
unsigned long lastSample = 0;
bool previousConnection = false;

String numberOrNull(float value) {
  return isnan(value) ? String("null") : String(value, 1);
}

bool outsideRange(float value, float minimum, float maximum) {
  return !isnan(value) && (value < minimum || value > maximum);
}

void updateAnomaly() {
  sensorDataAvailable = !isnan(temperature) || !isnan(humidity)
                     || !isnan(temperatureDht21) || !isnan(humidityDht21);
  gasAlert = gasThreshold >= 0 && gasLevel >= gasThreshold;
  anomalyDetected = outsideRange(temperature, minTemperature, maxTemperature)
                 || outsideRange(temperatureDht21, minTemperature, maxTemperature)
                 || outsideRange(humidity, minHumidity, maxHumidity)
                 || outsideRange(humidityDht21, minHumidity, maxHumidity)
                 || gasAlert;
}

void updateLcd() {
  lcd.setCursor(0, 0);
  if (anomalyDetected) {
    lcd.print("Anomalie        ");
    lcd.setCursor(0, 1);
    lcd.print("detectee        ");
  } else if (!sensorDataAvailable) {
    lcd.print("Erreur capteur  ");
    lcd.setCursor(0, 1);
    lcd.print("                ");
  } else if (gasThreshold < 0) {
    lcd.print("Seuil gaz regler");
    lcd.setCursor(0, 1);
    lcd.print("Calibration MQ-4");
  } else {
    lcd.print("Aucune anomalie ");
    lcd.setCursor(0, 1);
    lcd.print("                ");
  }
}

void sendState() {
  String body = "{\"temperature\":" + numberOrNull(temperature)
              + ",\"humidity\":" + numberOrNull(humidity)
              + ",\"temperatureDht21\":" + numberOrNull(temperatureDht21)
              + ",\"humidityDht21\":" + numberOrNull(humidityDht21)
              + ",\"gasAdc\":" + String(gasLevel);
  body += String(",\"gasAlert\":") + (gasThreshold < 0 ? "null" : gasAlert ? "true" : "false");
  body += String(",\"anomaly\":") + (anomalyDetected ? "true" : sensorDataAvailable && gasThreshold >= 0 ? "false" : "null");
  body += String(",\"led1\":") + (digitalRead(led1Pin) ? "true" : "false");
  body += String(",\"led2\":") + (digitalRead(led2Pin) ? "true" : "false");
  body += String(",\"buzzer\":") + (digitalRead(buzzerPin) ? "true}" : "false}");
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", body);
}

void setOutput() {
  String id = server.arg("id"), on = server.arg("on");
  int pin = -1;
  if (id == "led1") pin = led1Pin;
  if (id == "led2") pin = led2Pin;
  if (id == "buzzer") pin = buzzerPin;
  if (pin < 0 || (on != "0" && on != "1")) {
    server.send(400, "text/plain", "Commande incorrecte");
    return;
  }
  digitalWrite(pin, on == "1" ? HIGH : LOW);
  sendState();
}

void setup() {
  Serial.begin(115200);
  for (auto pin : {led1Pin, led2Pin, buzzerPin}) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  }
  dht11.begin();
  dht21.begin();
  Wire.begin(21, 22);
  analogReadResolution(12);
  analogSetPinAttenuation(gasPin, ADC_11db);
  lcd.init();
  lcd.backlight();
  updateLcd();
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid, password);
  server.enableCORS(true);
  server.on("/api/state", HTTP_GET, sendState);
  server.on("/api/output", HTTP_POST, setOutput);
  server.begin();
}

void loop() {
  bool connected = WiFi.status() == WL_CONNECTED;
  if (connected && !previousConnection) {
    Serial.print("Adresse ESP32 : http://");
    Serial.println(WiFi.localIP());
  }
  previousConnection = connected;
  if (millis() - lastSample >= 2500) {
    lastSample = millis();
    humidity = dht11.readHumidity();
    temperature = dht11.readTemperature();
    humidityDht21 = dht21.readHumidity();
    temperatureDht21 = dht21.readTemperature();
    gasLevel = analogRead(gasPin);
    updateAnomaly();
    updateLcd();
  }
  server.handleClient();
  delay(2);
}
