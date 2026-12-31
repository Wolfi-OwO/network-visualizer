# UC: Paket senden und Pfad verfolgen

## Beschreibung

Der Bearbeiter sendet in einer aufgebauten Topologie ein Paket von einem
Quellgerät zu einem Zielgerät und beobachtet, wie es das Netzwerk Hop-für-Hop
durchläuft. Das System bestimmt den Pfad per Longest-Prefix-Match anhand der
Routing-Tabellen, prüft an jedem Übergang die Firewall-Regeln (ingress und
egress), wendet am Internet-Rand NAT an, dekrementiert die TTL und setzt
VLAN-Isolation sowie Subnetz-Segmentierung durch. Jeder Schritt wird animiert;
bei einer Blockierung nennt das System den konkreten Grund.

Der Hauptnutzen ist ein didaktisches, sofort sichtbares Verständnis dafür,
_warum_ Verkehr fließt oder blockiert wird — ein Lerneffekt, den reine
Tabellen nicht bieten. Der Use Case setzt eine bestehende Topologie voraus
(siehe [UC: Netzwerktopologie erstellen](uc-topologie-erstellen.md)).

## Akteur(e)

- Primärer Akteur: Bearbeiter
- Weitere Akteure
  - Gast (nutzt denselben Ablauf im gemeinsamen lokalen Arbeitsbereich)
  - System (wertet Routing, Firewall, NAT, TTL und VLAN aus)

## Vorbedingung(en)

- Eine Topologie mit mindestens zwei verbundenen Geräten ist vorhanden
- UND Quell- und Zielgerät sind eingeschaltet und besitzen eine IP-Adresse

## Nachbedingung(en)

- Der ermittelte Pfad ist Hop-für-Hop visualisiert
- UND das Ergebnis (zugestellt oder blockiert samt Grund) ist dargestellt
- Der Zustand der Topologie bleibt unverändert (lesender Vorgang)

## Trigger(s)

- User-Interaktion: Bearbeiter löst in der Sende-Leiste die Aktion _Send_ aus

## Normaler Ablauf

1. Bearbeiter wählt in der Sende-Leiste ein Quellgerät und ein Zielgerät aus.
2. Bearbeiter wählt den Pakettyp (z. B. ICMP/Ping) und optional die TTL sowie die Geschwindigkeit (Fast/Normal/Slow).
3. Bearbeiter löst die Aktion _Send_ aus.
4. Das System ermittelt am aktuellen Knoten per Longest-Prefix-Match den nächsten Hop.
5. Das System prüft die Firewall-Regeln des ausgehenden und des eingehenden Anschlusses sowie VLAN- und Subnetz-Zugehörigkeit.
6. Das System dekrementiert die TTL und wendet, sofern der Internet-Rand überschritten wird, NAT an.
7. Das System animiert den Sprung zum nächsten Hop.
8. Die Schritte 4 bis 7 werden wiederholt, bis das Zielgerät erreicht ist.
9. Das System markiert das Paket als zugestellt und zeigt den vollständigen Pfad an.

![Paket senden und Pfad verfolgen: Normaler Ablauf](diagrams/paket-senden-aktivitaet.svg)

[PlantUML-Quelle](diagrams/paket-senden-aktivitaet.puml)

## Alternative Abläufe

### Blockierung durch Firewall

Verweigert in Schritt 5 eine Firewall-Regel (oder das implizite Deny) den
Verkehr, so stoppt das System das Paket am betroffenen Hop und zeigt die Regel
bzw. den Grund an. Das Paket wird nicht zugestellt.

### TTL abgelaufen

Erreicht die TTL in Schritt 6 den Wert 0, bevor das Ziel erreicht ist, verwirft
das System das Paket und meldet _TTL abgelaufen_.

### VLAN-Isolation oder fehlende Route

Liegen Quelle und Ziel in isolierten VLANs bzw. getrennten Subnetzen ohne
gültige Route, meldet das System die fehlende Erreichbarkeit mit
entsprechendem Grund (keine Route / VLAN-Isolation).

### Gerät ausgeschaltet

Ist ein Gerät auf dem Pfad ausgeschaltet, kann das Paket es nicht passieren; das
System bricht am letzten erreichbaren Hop ab.

## UML Diagramme

### Domain Modell

![Paket senden und Pfad verfolgen: Domain Modell](diagrams/paket-senden-domain-modell.svg)

[PlantUML-Quelle](diagrams/paket-senden-domain-modell.puml)

### Sequenzdiagramm

Das folgende Sequenzdiagramm zeigt die Auswertung eines Hops zwischen den
beteiligten Diensten.

![Paket senden und Pfad verfolgen: Sequenzdiagramm](diagrams/paket-senden-sequenzdiagramm.svg)

[PlantUML-Quelle](diagrams/paket-senden-sequenzdiagramm.puml)

### Zustandsdiagramm

Das folgende Diagramm zeigt die Zustände eines gesendeten Pakets.

![Paket senden und Pfad verfolgen: Zustandsdiagramm](diagrams/paket-senden-zustandsdiagramm.svg)

[PlantUML-Quelle](diagrams/paket-senden-zustandsdiagramm.puml)

## Relevante Anforderungen

- REQ-SIM-1
- REQ-SIM-2
- REQ-SIM-3
- REQ-SIM-4
- REQ-SIM-5
- REQ-SIM-6
- REQ-NB-4
