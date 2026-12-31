# Use Cases — NetViz

Diese Dokumentation beschreibt die zentralen Anwendungsfälle (Use Cases) von
**NetViz**, einem Werkzeug zum Entwerfen, Visualisieren und Simulieren von
Netzwerken im Browser. Sie beschreibt die fachliche Sicht: _wer_ nutzt das System _wofür_ und _wie_ läuft das ab.

Die einzelnen Use Cases sind nach der vorgegebenen Vorlage strukturiert
(Beschreibung, Akteure, Vor-/Nachbedingungen, Trigger, normaler Ablauf,
alternative Abläufe, UML-Diagramme, relevante Anforderungen).

## Akteure

| Akteur            | Beschreibung                                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Gast**          | Nicht angemeldeter Benutzer. Arbeitet im gemeinsamen lokalen Arbeitsbereich und kann Netzwerk-Builder, Paket-Mitschnitt und CIDR-Rechner ohne Konto nutzen.                    |
| **Bearbeiter**    | Angemeldeter Benutzer mit der Rolle `editor`. Erstellt und bearbeitet seine eigenen, isolierten Netzwerke.                                                                     |
| **Betrachter**    | Angemeldeter Benutzer mit der Rolle `viewer`. Nur-Lese-Zugriff auf Daten.                                                                                                      |
| **Administrator** | Angemeldeter Benutzer mit der Rolle `admin`. Verwaltet Benutzer und Rollen, liest Audit-Log und Systemmetriken. Der erste angemeldete Benutzer wird automatisch Administrator. |
| **System**        | Sekundärer Akteur. Führt automatisierte Abläufe aus (DHCP-Vergabe beim Einschalten, kontinuierliche Verkehrssimulation, Paket-Trace-Auswertung).                               |

Die Rollen sind hierarchisch: `admin` schließt die Rechte von `editor` ein,
`editor` die von `viewer`.

## Use-Case-Diagramme

### Netzwerk-Design

![Use Cases: Netzwerk-Design](diagrams/uebersicht-netzwerk-design.svg)

[PlantUML-Quelle](diagrams/uebersicht-netzwerk-design.puml)

### Simulation und Analyse

![Use Cases: Simulation und Analyse](diagrams/uebersicht-simulation-und-analyse.svg)

[PlantUML-Quelle](diagrams/uebersicht-simulation-und-analyse.puml)

### Paket-Mitschnitt

![Use Cases: Paket-Mitschnitt](diagrams/uebersicht-paket-mitschnitt.svg)

[PlantUML-Quelle](diagrams/uebersicht-paket-mitschnitt.puml)

### Subnetz-Berechnung

![Use Cases: Subnetz-Berechnung](diagrams/uebersicht-subnetz-berechnung.svg)

[PlantUML-Quelle](diagrams/uebersicht-subnetz-berechnung.puml)

### Konten und Administration

![Use Cases: Konten und Administration](diagrams/uebersicht-konten-und-administration.svg)

[PlantUML-Quelle](diagrams/uebersicht-konten-und-administration.puml)

## Detaillierte Use Cases

| Use Case                                                       | Bereich              | Primärer Akteur |
| -------------------------------------------------------------- | -------------------- | --------------- |
| [UC: Netzwerktopologie erstellen](uc-topologie-erstellen.md)   | Netzwerk-Design      | Bearbeiter      |
| [UC: Paket senden und Pfad verfolgen](uc-paket-senden.md)      | Simulation & Analyse | Bearbeiter      |
| [UC: Paket-Mitschnitt durchführen](uc-paket-mitschnitt.md)     | Paket-Mitschnitt     | Gast            |
| [UC: Subnetz berechnen](uc-subnetz-berechnen.md)               | Subnetz-Berechnung   | Gast            |
| [UC: Benutzerrollen verwalten](uc-benutzerrollen-verwalten.md) | Administration       | Administrator   |

Die referenzierten Anforderungen sind im
[Anforderungskatalog](requirements.md) gesammelt.
