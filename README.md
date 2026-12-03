# Station IoT — prise en main
Le PC exécute le tableau de bord Angular 19. L’ESP32 DevKit WROOM-32 lit un DHT11, un DHT21 et un MQ-4, affiche l’état d’anomalie sur un LCD I2C et pilote deux LED et un module buzzer actif. La webcam USB est branchée au PC. Le navigateur affiche son image localement. La configuration Angular, les dépendances verrouillées, les fichiers TypeScript de configuration et les réglages d’édition proviennent de l’exemple SmartAgriCom fourni. Le tableau de bord est un composant web local chargé par Angular.

## 1. Essayer sans matériel
Extraire entièrement le ZIP. Ouvrir public/demonstration.html dans un navigateur. Observer les deux mesures simulées et cliquer sur chaque commande. Pour tester la webcam, privilégier localhost (étape 2). Le mode démonstration ne contacte aucune carte.

## 2. Lancer le projet dans VS Code
Installer Node.js 22 (22.12 ou ultérieur dans la branche 22), avec npm. Ouvrir le dossier Station-IoT dans VS Code. Dans Terminal > Nouveau terminal :
```sh
npm ci
npm start
```
Ouvrir http://localhost:4200 sur le PC. Utiliser cette version HTTP pour la maquette. Le navigateur peut demander une autorisation d’accès au réseau local. Les fichiers d’interface modifiables sont public/station.js et public/station.css. Le point d’entrée Angular est src/main.ts. Pour compiler, utiliser npm run build.

## 3. Câbler la carte principale hors tension
| Élément | Branchement sur le DevKit WROOM-32 |
| --- | --- |
| DHT11 | VCC vers 3V3, GND vers GND, DATA vers GPIO4. Pour un capteur nu, ajouter une résistance de rappel de 4,7 à 10 kΩ entre DATA et 3V3. |
| DHT21 (AM2301) | VCC vers 3V3, GND vers GND, DATA vers GPIO16. Utiliser une broche distincte du DHT11; pour un capteur nu, ajouter sa propre résistance de rappel de 4,7 à 10 kΩ entre DATA et 3V3. |
| MQ-4 analogique | Alimenter le module selon sa référence. AO vers GPIO34 (ADC1). Si AO peut dépasser 3,3 V, utiliser un diviseur de tension; par exemple 10 kΩ entre AO et GPIO34 et 20 kΩ entre GPIO34 et GND pour un module 5 V. Relier les masses. |
| LCD 16×2 avec adaptateur I2C | SDA vers GPIO21 et SCL vers GPIO22; adresse I2C configurée à 0x27. Alimenter selon la référence du module et relier les masses. Si SDA/SCL sont tirées au 5 V par l’adaptateur, intercaler un convertisseur de niveau I2C bidirectionnel : les GPIO de l’ESP32 ne tolèrent pas le 5 V. |
| LED 1 | GPIO25 → résistance 330 Ω → anode, cathode vers GND. |
| LED 2 | GPIO26 → résistance 330 Ω → anode, cathode vers GND. |
| Module buzzer actif à commande HIGH | Signal vers GPIO27, masse commune, alimentation selon le module. Utiliser un module avec étage de commande et entrée compatible 3,3 V. Un buzzer nu demande un étage de commande adapté. |
| Caméra | Webcam USB branchée sur le PC qui affiche le tableau de bord. |

Vérifier le brochage imprimé sur le capteur et la référence de la carte avant câblage.

## 4. Programmer l’ESP32 principal dans Arduino IDE
1. Installer le paquet « esp32 by Espressif Systems » dans le gestionnaire de cartes. Si absent, ajouter https://espressif.github.io/arduino-esp32/package_esp32_index.json aux URL supplémentaires du gestionnaire dans les préférences.
2. Installer « DHT sensor library » d’Adafruit, sa dépendance « Adafruit Unified Sensor » et « LiquidCrystal I2C » de Frank de Brabander.
3. Ouvrir arduino/StationIoT/StationIoT.ino. Remplacer NOM_DU_WIFI et MOT_DE_PASSE par les identifiants du réseau 2,4 GHz.
4. Pour le DevKit WROOM-32 générique, choisir ESP32 Dev Module et le port USB, puis téléverser. Ouvrir le moniteur série à 115200 bauds et appuyer sur EN. Copier l’adresse affichée.
5. Depuis le navigateur du PC sur le même réseau, ouvrir http://ADRESSE_ESP32/api/state (remplacer ADRESSE_ESP32 par l’IP réelle). Des valeurs null pendant le démarrage sont normales. Si elles persistent, vérifier le type de DHT, DATA et la résistance de rappel.

Le LCD affiche « Anomalie detectee » si une mesure valide sort des limites configurées (température < 15 °C ou > 35 °C, humidité < 30 % ou > 80 %, ou MQ-4 atteignant ou dépassant son seuil ADC). Le seuil MQ-4 vaut `-1` par défaut : après le préchauffage recommandé par le fabricant, relever la valeur en air propre via `/api/state`, choisir un seuil selon la documentation du module et remplacer `-1` dans `StationIoT.ino`. Tant que le seuil n’est pas défini, le LCD indique « Seuil gaz regler » et le tableau de bord ne déclare pas « Aucune anomalie ». La valeur MQ-4 est une lecture ADC brute, pas une concentration en ppm. Ne pas libérer de gaz pour tester le capteur. Les capteurs MQ nécessitent une calibration selon leur documentation; cette maquette n’est pas un détecteur de gaz certifié et ne doit pas servir à la sécurité des personnes.

## 5. Préparer la caméra
Brancher la webcam USB au PC et ouvrir le tableau de bord sur http://localhost:4200. Cliquer sur Démarrer la caméra et autoriser le navigateur à utiliser la vidéo. Après autorisation, choisir la webcam USB dans Source vidéo si la caméra intégrée du PC apparaît. Le navigateur utilise une résolution prise en charge par la webcam. Ce test fonctionne même en mode démonstration.

## 6. Faire la démonstration
Connecter le PC et le DevKit au même réseau Wi-Fi. Dans « Connexion à la maquette », saisir l’IP du DevKit puis cliquer sur Connecter.
1. Vérifier la mention « ESP32 connecté », les mesures des deux capteurs DHT, la lecture ADC du MQ-4 et l’état d’anomalie. Les courbes montrent jusqu’aux 24 dernières lectures.
2. Allumer puis éteindre chaque LED séparément. Activer puis désactiver le buzzer. Les boutons reflètent l’état logique renvoyé par la carte. Une sortie conserve son état si le navigateur est fermé.
3. Démarrer puis arrêter la vidéo. En cas de panne vidéo, tester la webcam dans l’application Caméra de Windows, puis fermer cette application et réessayer dans le navigateur.
4. Débrancher le DevKit pour observer la perte de connexion. Les valeurs deviennent indisponibles et les boutons se bloquent. Le tableau réessaie automatiquement.

## Échanges réseau
GET /api/state renvoie temperature et humidity du DHT11, temperatureDht21 et humidityDht21, gasAdc (lecture brute 0–4095), gasAlert (true, false ou null tant que le seuil n’est pas configuré), anomaly (true, false ou null si les capteurs ne permettent pas de conclure), led1, led2 et buzzer. Une mesure DHT illisible est null. Les trois sorties sont des booléens. POST /api/output?id=led1&on=1 fixe une sortie puis renvoie l’état complet. Les identifiants acceptés sont led1, led2, buzzer et les valeurs sont 0 et 1. La vidéo arrive directement par USB sur le PC. Cette maquette utilise un réseau local de TP de confiance, avec commandes HTTP sans authentification.
