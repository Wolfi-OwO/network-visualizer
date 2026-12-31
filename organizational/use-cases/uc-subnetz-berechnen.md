# UC: Subnetz berechnen

## Beschreibung

Der Gast berechnet mit dem CIDR-Rechner zu einer Netzangabe (z. B.
`192.168.1.0/24`) die vollständige Subnetz-Information: Netz- und
Broadcast-Adresse, erste und letzte Host-Adresse, Subnetz- und Wildcard-Maske,
Host-Anzahl, IP-Klasse und Private-Range-Erkennung. Ergänzend werden Netz-,
Masken- und Adressbits binär dargestellt. Auf Basis desselben Werkzeugs kann der
Benutzer ein Netz in mehrere gleich große Subnetze aufteilen oder aus mehreren
Netzen das kleinste umschließende Supernetz bilden.

Der Hauptnutzen ist eine schnelle, fehlerfreie Subnetz-Planung ohne manuelle
Bit-Rechnerei; ungültige Eingaben werden strikt abgewiesen.

## Akteur(e)

- Primärer Akteur: Gast
- Weitere Akteure
  - System (führt die Berechnung und die Validierung aus)

## Vorbedingung(en)

- Die Anwendung ist im Browser geöffnet und die Seite _CIDR Calculator_ ist aufgerufen

## Nachbedingung(en)

- Das Berechnungsergebnis ist dargestellt (lesender Vorgang, kein Zustand wird persistiert)

## Trigger(s)

- User-Interaktion: Gast betätigt _Calculate_ oder wählt ein Preset

## Normaler Ablauf

1. Gast gibt eine Netzangabe in CIDR- oder Masken-Notation ein oder wählt ein Preset.
2. Gast betätigt _Calculate_.
3. Das System validiert die Eingabe.
4. Das System berechnet Netz-, Broadcast-, erste/letzte Host-Adresse, Masken, Host-Anzahl, IP-Klasse und Private-Range.
5. Das System stellt das Ergebnis dar, inklusive Binärdarstellung von IP, Maske und Netzadresse sowie einer Adressraum-Visualisierung.
6. Gast teilt das Netz optional über den Subnetz-Splitter in mehrere gleich große Subnetze auf.
7. Gast bildet optional aus mehreren Netzangaben das kleinste umschließende Supernetz.

![Subnetz berechnen: Normaler Ablauf](diagrams/subnetz-berechnen-aktivitaet.svg)

[PlantUML-Quelle](diagrams/subnetz-berechnen-aktivitaet.puml)

## Alternative Abläufe

### Ungültige Eingabe

Erkennt das System in Schritt 3 eine ungültige Eingabe (fehlerhafte Oktette,
unzulässiges Präfix, unpassende Maske), so bricht es ab und zeigt eine
verständliche Fehlermeldung; es wird kein Ergebnis dargestellt.

### Supernetz nicht bildbar

Lassen sich die in Schritt 7 angegebenen Netze nicht zu einem sinnvollen
Supernetz zusammenfassen, meldet das System dies und bildet kein Ergebnis.

## UML Diagramme

### Domain Modell

![Subnetz berechnen: Domain Modell](diagrams/subnetz-berechnen-domain-modell.svg)

[PlantUML-Quelle](diagrams/subnetz-berechnen-domain-modell.puml)

### Sequenzdiagramm

Das folgende Sequenzdiagramm zeigt die Berechnung über die REST-Schnittstelle.

![Subnetz berechnen: Sequenzdiagramm](diagrams/subnetz-berechnen-sequenzdiagramm.svg)

[PlantUML-Quelle](diagrams/subnetz-berechnen-sequenzdiagramm.puml)

### Zustandsdiagramm

Das folgende Diagramm zeigt die Zustände der Rechner-Ansicht.

![Subnetz berechnen: Zustandsdiagramm](diagrams/subnetz-berechnen-zustandsdiagramm.svg)

[PlantUML-Quelle](diagrams/subnetz-berechnen-zustandsdiagramm.puml)

## Relevante Anforderungen

- REQ-CIDR-1
- REQ-CIDR-2
- REQ-CIDR-3
- REQ-CIDR-4
- REQ-CIDR-5
