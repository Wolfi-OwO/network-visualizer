# Datenschutzerklärung (Privacy Policy)

**NetViz — Network Visualizer & Simulator**  
**Gültig ab:** 2026-08-23  
**Zuletzt aktualisiert:** 2027-01-02

Verantwortlich: Phillip Kofler, Österreich  
Kontakt: [koflerphillip@outlook.com](mailto:koflerphillip@outlook.com)

---

## 1. Einleitung und Geltungsbereich

Diese Datenschutzerklärung erklärt, wie NetViz („die Anwendung") personenbezogene Daten verarbeitet. Die Anwendung wird betrieben durch Phillip Kofler (nachfolgend: „Betreiber", „wir" oder „uns").

**Rechtliche Grundlagen:**

- DSGVO (Datenschutz-Grundverordnung der EU)
- Österreichisches Datenschutzgesetz (DSG)
- E-Commerce-Gesetz (ECG)
- Telekommunikationsgesetz 2021 (TKG 2021), § 165 Abs. 3 — Cookies

---

## 2. Verantwortlicher und Kontakt

**Datenverantwortlicher:**

- Name: Phillip Kofler
- Anschrift: Oberrainer Straße 53b, 9586 Fürnitz, Kärnten, Österreich
- Email: [koflerphillip@outlook.com](mailto:koflerphillip@outlook.com)

---

## 3. Welche Daten wir verarbeiten

### 3.1 Automatisch erfasste Daten

#### Kontodaten

- **Google / Microsoft User ID** (OAuth)
- **Email-Adresse** (von OAuth-Anbieter)
- **Profilbild-URL** (falls vorhanden)
- **Anzeigename**

#### Sitzungsdaten

- **Session-Cookies** (JWT-Tokens in httpOnly)
- **Gast-Cookie** `netviz_guest` (zufällige Kennung, nur ohne Anmeldung)

#### Netzwerk-Topologien (Nutzer-erstellt)

- **Netzwerk-Designs** (nodes, edges, labels)
- **Gerätekonfigurationen** (routers, switches, firewalls, etc.)
- **Kanal-Parameter** (bandwidth, latency, VLAN-IDs)
- **Konfigurationen** (Namen, Beschreibungen)

#### Audit-Logs

- **Administrative Aktionen:** Wer änderte was und wann
- **Mutating Operations:** Network create/update/delete, user role changes

### 3.2 Optionale Daten (mit Zustimmung)

- **Google Analytics** (falls aktiviert)
- **Error Tracking** (Sentry, Rollbar — falls aktiviert)

---

## 4. Rechtsgrundlagen für die Datenverarbeitung

| Datenart            | Rechtsgrundlage      | Erklärung                                 |
| ------------------- | -------------------- | ----------------------------------------- |
| Kontodaten (OAuth)  | Art. 6 Abs. 1 lit. a | Einwilligung bei OAuth Sign-In            |
| Sitzungsdaten       | Art. 6 Abs. 1 lit. b | Erforderlich zur Service-Bereitstellung   |
| Netzwerk-Topologien | Art. 6 Abs. 1 lit. b | Nutzerdaten für den Service               |
| Audit-Logs          | Art. 6 Abs. 1 lit. c | Rechtliche Compliance und Fraud-Detection |
| Google Analytics    | Art. 6 Abs. 1 lit. a | Explizite Cookie-Zustimmung erforderlich  |

---

## 5. Datenverarbeitungszwecke und Speicherdauer

| Zweck                      | Speicherdauer         | Basis         |
| -------------------------- | --------------------- | ------------- |
| Service-Bereitstellung     | Solange Konto aktiv   | Art. 6 lit. b |
| Audit-Logging              | 90 Tage               | Art. 6 lit. c |
| Backup & Disaster Recovery | 30 Tage nach Löschung | Art. 6 lit. b |
| Analytics (optional)       | Bis Consent entzogen  | Art. 6 lit. a |

---

## 6. Drittanbieter und Datenfreigaben

### 6.1 OAuth-Anbieter

- **Google & Microsoft** — User ID, Email, Profilbild
- Datenschutzerklärungen: Google Privacy Policy, Microsoft Privacy Statement

### 6.2 Cloud-Infrastruktur

- **Hosting-Provider:** Contabo GmbH (virtueller Server, Docker-Container hinter Caddy; Container-Images liegen in der Azure Container Registry)
- **Datenbank:** MongoDB Atlas (Cloud-gehostet, Zugangsdaten als Server-Geheimnis auf dem Host, nicht im Code)
- **Backups:** Der Betreiber richtet kein eigenes Backup-Verfahren ein; eine Datensicherung erfolgt nur im Rahmen des jeweiligen Tarifs von MongoDB Atlas. Gelöschte Konten werden deshalb mit der Löschung in der Datenbank entfernt.
- Standard Contractual Clauses (SCCs) in place für EU-Transfers

### 6.3 Optional: Analytics & Monitoring

- **Google Analytics 4** (falls aktiviert, nur mit Consent)
- **Sentry/Error Tracking** (falls aktiviert)
- Link zu Privacy Policies bereitgestellt

---

## 7. Betroffenenrechte (Art. 12–22 DSGVO)

Ein Teil dieser Rechte lässt sich bereits selbst ausüben, ohne Anfrage per Email: die API stellt die Endpunkte `GET /api/me/export` (Datenexport) und `DELETE /api/me` (Kontolöschung) bereit. Sie sind in der Anwendung unter „Konto“ (Klick auf Ihren Namen in der Seitenleiste) mit einem Klick erreichbar. Alternativ können Sie Ihre Rechte weiterhin per Email geltend machen.

### Recht auf Auskunft (Art. 15)

- Anfrage an: [koflerphillip@outlook.com](mailto:koflerphillip@outlook.com)
- Antwortfrist: 30 Tage
- Format: JSON oder CSV

### Recht auf Löschung (Art. 17)

- Selbstständig über `DELETE /api/me` oder per Anfrage an obiger Email-Adresse
- Löschung Ihres Kontos und aller Ihrer Netzwerk-Topologien erfolgt sofort, ohne Wartezeit
- Audit-Logs zu Ihrem Konto werden unabhängig davon 90 Tage aufbewahrt, dann automatisch gelöscht
- Backups: Nach 30 Tagen entfernt

### Recht auf Datenportabilität (Art. 20)

- Selbstständig über `GET /api/me/export` (JSON-Download) oder per Anfrage an obiger Email-Adresse

### Recht auf Beschwerde (Art. 77)

- **Österreichische Datenschutzbehörde (DSB):**
  - Wickenburggasse 8, 1080 Wien
  - Email: [dsb@dsb.gv.at](mailto:dsb@dsb.gv.at)
  - Web: www.dsb.gv.at

---

## 8. Datensicherheit

✅ **HTTPS/TLS 1.3** für alle Verbindungen  
✅ **JWT-Tokens** in httpOnly, Secure, SameSite=Strict Cookies  
✅ **Rate Limiting** auf allen API-Endpoints  
✅ **Input Validation** gegen XSS, SQL Injection  
✅ **Audit Logging** aller sensiblen Aktionen

---

## 9. Cookies und Analytics

### Erforderliche Cookies

- `session` — JWT-Token (httpOnly, Secure, SameSite=Strict)
- `XSRF-TOKEN` — CSRF-Schutz
- `netviz_guest` — ordnet Besuchern ohne Konto ihre eigenen Netzwerke zu (httpOnly, SameSite=Lax). Gespeichert wird nur ein Hash der Kennung. Cookie und Gast-Netzwerke werden 90 Tage nach dem letzten Besuch gelöscht; die Löschung des Cookies beendet den Zugriff sofort.
- **Speicher im Browser** (ohne Personenbezug am Server): Arbeitskopie des Netzwerks, gelöste Reparatur-Aufgaben und, als installierbare App, die Programmdateien im Service-Worker-Cache. Antworten der API werden dort nicht gespeichert.
- **Teilen-Links** enthalten das ganze Netzwerk im Adressteil nach dem `#`. Dieser Teil wird nicht an den Server gesendet und dort nicht gespeichert; wer den Link hat, sieht alle Namen und Adressen darin.
- **Kurze Teilen-Links** entstehen nur auf Knopfdruck: Eine Kopie des Netzwerks (mit allen Namen und Adressen darin) wird auf dem Server gespeichert, dem Konto bzw. Gast-Cookie zugeordnet, und ist für jede Person mit dem Link lesbar. Beim Erstellen wird die Laufzeit gewählt (ohne Konto höchstens 90 Tage; mit Konto bis 1 Jahr oder ohne Ablauf); nach Ablauf wird die Kopie gelöscht. Ein Link ohne Ablauf bleibt bestehen, bis er gelöscht wird. Die Kopie lässt sich im Teilen-Dialog jederzeit löschen, ist im Datenexport enthalten und wird mit dem Konto gelöscht.
- **Bestenliste:** Beim ersten Öffnen einer Reparatur-Aufgabe speichert der Server Startzeit und Aufgabe, nach dem Lösen die benötigte Zeit, zugeordnet dem Konto bzw. Gast-Cookie. Öffentlich sichtbar ist nur, wer selbst einen Namen dafür eingibt: dann erscheinen dieser Name und die Zeiten für alle. Ein Spitzname genügt, der echte Name ist nicht nötig. Der Eintrag lässt sich auf der Seite jederzeit entfernen, ist im Datenexport enthalten und wird mit dem Konto gelöscht (Gäste: 90 Tage nach dem letzten Besuch). Unpassende Namen kann die Verwaltung entfernen.
- **Mein Netzwerk:** Das Scan-Skript läuft auf dem eigenen Rechner und liest Gerätenamen, Typen und Adressen im eigenen Netz. Das Ergebnis wird auf diesem Rechner verschlüsselt und über den Server an den Browser-Tab weitergereicht, aus dem der Befehl kopiert wurde. Den Schlüssel haben nur das Skript und dieser Tab, der Server kann den Inhalt nicht lesen. Er hält ihn nur für die Übergabe im Arbeitsspeicher und speichert ihn nicht. Wartet kein Tab, öffnet das Skript die Seite selbst; das Ergebnis steht dann in der Adresse hinter „#“, die der Browser nicht an den Server sendet. Die Zeichnung bleibt im Browser. Passwörter für Router, Mesh-Systeme, Switches oder Powerline-Adapter werden nur an das jeweilige Gerät gesendet und nicht gespeichert. Ausnahme eero: Diese Geräte geben im Heimnetz keine Auskunft. Findet das Skript eero-Geräte, weist es darauf hin und fragt nach der E-Mail-Adresse oder Telefonnummer des eero-Kontos. Nur wer sie eingibt, meldet sich mit einem von eero zugesandten Code direkt bei den Servern von eero an; das Skript liest dort einmal die Liste der Netze dieses Kontos und deren eero-Geräte, um das eigene Netz zu finden, danach nur für dieses die Liste der verbundenen Geräte, und meldet sich wieder ab. E-Mail-Adresse, Telefonnummer und Code gehen nur an eero und werden nicht gespeichert. NetViz erhält sie nicht. Freebox: Das Skript fragt zuerst und verlangt kein Passwort; der Zugriff wird an der Freebox selbst bestätigt. Es liest die Geräteliste und meldet sich ab. Die Freebox behält danach einen Eintrag „NetViz scan“ in ihrer Anwendungsliste, den Sie dort löschen können. Wird die Zeichnung im Netzwerk-Editor verwendet (z. B. ping, Teilen), gehen die Geräteadressen wie bei jedem anderen Netzwerk an den Server. Fehlt Python unter Windows, lädt das Skript es von python.org.

### Optional (mit Zustimmung)

- **Google Analytics 4** — Performance Tracking
- **Preferences** — Language, Dark Mode

Cookie-Banner zeigt Optionen zur Akzeptanz/Ablehnung.

---

## 10. Kontakt bei Datenschutzfragen

**Datenschutz-Kontakt:**  
Phillip Kofler  
Email: [koflerphillip@outlook.com](mailto:koflerphillip@outlook.com)

Antwortzeit: 5–10 Arbeitstage

---

Gültig ab: 2026-08-23
