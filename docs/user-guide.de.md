<!-- source: die deutsche Anleitung ohne ihre Seitenkapitel. `npm run gen:guide`
     schreibt userDocs/README.de.md aus dieser Datei. Jede "manual"-Zeile füllt
     es mit der Hilfe dieser Seite in der App (src/manuals/, Worte im
     Katalog). Ein Fakt über eine Seite gehört in ihre Hilfe, nie hierher.
     Diese Datei hält das Gerüst von docs/user-guide.md: dieselben
     Überschriften und manual-Zeilen in derselben Reihenfolge. -->

# Rüstmeister

Rüstmeister ist eine Desktop-App für Raid: Shadow Legends unter Windows. Sie liest
dein Konto aus dem laufenden Spiel. In deinem Konto ändert sich nichts,
außer du klickst auf einen Button, der das sagt.

In der App öffnet das Fragezeichen neben dem Namen einer Seite ihre Hilfe. Dort
steht derselbe Text wie hier, mit Bildern.

## Was du brauchst

- Windows 10 oder 11.
- Raid: Shadow Legends, installiert über Plarium Play.
- Etwa 500 MB freien Speicherplatz.

## Der erste Start

1. Starte Rüstmeister und öffne die Seite **Start**.
2. Klicke auf **Spiel starten**. Der erste Start dauert länger.
3. Melde dich im Spiel an. Die Lampe **Spiel** oben rechts wird grün.

Ist Raid schon offen, klicke auf **Mit laufendem Spiel verbinden**. Die App
gleicht das Konto ab, sobald das Spiel verbunden ist. Danach gleicht sie es
alle paar Sekunden ab. **Spiel abgleichen** in der oberen Leiste liest
alles neu.

Rüstmeister läuft nur einmal. Ein zweiter Start holt das offene Fenster nach vorn.

Ein abgeglichenes Konto geht auch ohne das Spiel. Nur Ausrüsten, Verkaufen,
Verbessern und Spielen brauchen es.

Die App lernt neue und geänderte Champions, während das Spiel offen ist,
außerhalb eines Kampfes. Sie liest Name, Element, Fraktion, Seltenheit,
Fähigkeiten und Schaden. Nach einem Spiel-Update prüft sie die Fähigkeiten
deiner Champions neu, in kleinen Schritten. Was sie gelernt hat, behält sie.
Beim nächsten Start weiß sie es auch bei geschlossenem Spiel.

Die App zeigt die Bilder des Spiels. Sie nimmt sie aus den Dateien des Spiels
auf deinem PC, also darf das Spiel geschlossen sein. Bilder neuer Champions
kommen weiter aus dem offenen Spiel.

## Die obere Leiste

- **Update**: erscheint, solange es eine neuere Version der App gibt. Ein
  Klick zeigt die neue Version auf der Startseite.
- **Spiel**: grün, solange es verbunden ist. Ein Klick hält jedes Lesen des
  Spiels an.
- **Creator**: grün, solange die App dem Sellfile Creator Ausrüstung
  übergibt. Ein Klick hält die Übergabe an.
- **Dein Konto wird gelesen**: ein Balken mit Prozentzahl, solange die App das
  ganze Konto liest. Das ist beim ersten Mal so und nach **Spiel abgleichen**.
- **Routine**: erscheint, sobald du eine Routine hast. Grün, solange eine
  spielt. Ein Klick hält sie an. Ein zweiter Klick setzt sie fort. Grau,
  solange keine spielt. Ein Klick spielt dann die Routine, die auf der Seite
  Routine gewählt ist.
- **Optimizer**: grün, solange ein Lauf läuft. Ein Klick hält den Lauf an.
- **Spiel abgleichen** zeigt die abgeglichenen Champions und Teile mit der
  Zeit des letzten Abgleichs. Ein Klick liest alles neu aus dem Spiel. Das
  geht nur, solange das gezeigte Konto im Spiel angemeldet ist.
- Der Konto-Button zeigt, welches Konto du siehst. Sein Menü listet jedes
  abgeglichene Konto. Ein grüner Punkt markiert jedes Konto im Spiel. Dort
  kannst du ein Konto auch vergessen.

Ein Klick auf den Namen der App in der Seitenleiste öffnet **Info**: Version,
**Neuigkeiten** und diesen Text.

Unter den Seiten zeigt die Seitenleiste die Ressourcen, die eine Routine
ausgibt. Sie zeigt Energie, Silber, Juwelen und Versuche für die
Multi-Schlacht. Sie zeigt die Marken der drei Arenen. Sie zeigt die Schlüssel
der Clan-Bosse, der Dungeons und des Kluftverschlingers.
Alle Krypta-Schlüssel stehen als eine Zahl. Zeige auf einen, um seinen Namen zu sehen.
Große Zahlen stehen gekürzt da: 91.7M. Rechtsklicke auf eine und wähle
**Ausblenden**, um sie wegzunehmen. Rechtsklicke auf die Ressourcen und wähle
**Alle anzeigen**, um jede zurückzuholen.

In einem schmaleren Fenster ist die Seitenleiste eine Spalte aus Symbolen.
Sie lässt die Ressourcen weg: Die Startseite zeigt sie alle. In einem Fenster, so schmal
wie ein Handy, sind die Seiten eine Leiste unten. **Mehr** hält den Rest.

## Start

- Die Spielkarte: **Spiel starten** und **Mit laufendem Spiel verbinden**.
- Die Kontokarte: Name, Level und Stärke.
- Die Ressourcenkarte: Energie, Silber, Juwelen, Schlüssel und die anderen
  Zähler. Basalt steht bei den Relikt-Materialien, eine Zahl pro Rang.

Eine neuere Version der App bekommt oben eine Karte. Dort steht, was neu ist.
**Installieren und neu starten** lädt sie. Dann schließt sich die App,
installiert sie und startet neu. Solange ein Kampf, eine Routine, ein
Farm-Lauf oder der Optimizer läuft, wartet sie auf das Ende. **Später**
blendet die Karte bis zum nächsten Start aus. **Diese Version überspringen**
blendet sie aus, bis eine noch neuere da ist.

Die App fragt, bevor sie das Spiel schließt, um die Spielverbindung zu
aktualisieren. Lehnst du ab, wartet das Update auf den nächsten Spielstart.

## Champions

Jeder Champion des Kontos.

<!-- manual: champions -->

## Ausrüstung

Jedes Teil des Kontos als Karte, nach Set gruppiert.

<!-- manual: gear -->

## Relikte

Deine Relikte und Edelsteine, aus dem Spiel abgeglichen. Das Spiel muss
laufen.

<!-- manual: relics -->

## Teams

Ein Team sind Champions mit einem Ort, einem Kampfplan, einem Ziel und ihrer
gespeicherten Ausrüstung.

<!-- manual: teams -->

## Kampfplan

Der Kampfplan eines Teams sagt, was seine Champions einsetzen. Sein Kampfziel
sagt, was die App mit dem Ergebnis macht.

<!-- manual: plan -->

### Tasten

| Taste | Macht |
| --- | --- |
| Eingabe | fügt darunter eine Fähigkeitspriorität hinzu |
| Tab, Umschalt+Tab | rückt die Fähigkeitspriorität ein und aus |
| Alt+Hoch, Alt+Runter | verschiebt die Fähigkeitspriorität oder die Bedingungszeile |
| Alt+Rechts, Alt+Links | rückt die Bedingungszeile ein oder aus |
| N | setzt NOT auf die Bedingungszeile oder nimmt es weg |
| Entf | entfernt sie |
| Leertaste | öffnet die gewählte Bedingungszeile |
| Strg+C, Strg+X, Strg+V | kopiert, schneidet aus und fügt die Fähigkeitspriorität ein |

## Optimizer

Findet Ausrüstung für einen Champion oder nacheinander für jedes Mitglied
eines Teams. Geht ohne das Spiel.

<!-- manual: optimizer -->

## Kampf

Der Kampf als Aufzeichnung, mitgeschrieben, während er läuft.

<!-- manual: battle -->

## Routine

Kämpfe in einer Warteschlange. Eine Routine ist eine Liste von Schritten, die
nacheinander spielen.

<!-- manual: routine -->

## Farm

Energie, die auf ein Ziel hin ausgegeben wird. Die Farm ist ein Ort, ein Team
und Stoppregeln.

<!-- manual: farm -->

## Splitter-Zähler

Der Splitter-Zähler zählt deine Beschwörungen aus jedem Splitter. Das Spiel
zeigt nie, wie weit du bist.

<!-- manual: summons -->

## Arena-Statistik

Die Kämpfe, die deine Arena-Schritte gespielt haben. Die App fügt die Kämpfe
in der Klassik-Arena und der Tag-Team-Arena hinzu, die du von Hand gespielt
hast. Dazu kommen die Angriffe auf deine Verteidigung.

<!-- manual: arena -->

## Index

Jeder Champion, den ein Konto haben kann, zum Nachschlagen. Bosse und die
Gegner einer Stufe stehen nicht darin.

<!-- manual: index -->

## Orte

Die Orte des Spiels, zum Nachschlagen.

<!-- manual: places -->

## Sellfile Creator

Der Editor für Verkaufsregeln von RSL Helper, auf einer eigenen Seite. **In Seitenleiste anzeigen** in den Einstellungen schaltet die Seite ein.

<!-- manual: sfc -->

## Chat

**Chat** in der Seitenleiste öffnet ein zweites Fenster mit einem Modell,
das die App steuert.

- **Neuer Chat** und **Chats suchen**. Pro Chat **Umbenennen**,
  **Duplizieren** und **Löschen**.
- **Modell wählen** öffnet den Modell-Dialog. **Ein Modell auf diesem PC**
  listet Modelle, die auf deiner Grafikkarte laufen. **Herunterladen und
  laden** holt eines. **Oder eine API** nimmt eine API im Stil von OpenAI:
  OpenAI, OpenRouter, Ollama oder LM Studio. Der Schlüssel bleibt auf diesem
  PC.
- **Fokus** zeigt dem Modell nur die Werkzeuge eines Bereichs.

Was der Chat darf, folgt den Schaltern unter **Agentenzugriff**.

## Agentenzugriff

Am Anfang aus. Der erste Schalter unter **Agentenzugriff** öffnet die App für
Agenten auf diesem PC. Bekannte Agenten: Claude Code, Cursor, VS Code, Codex.
Sie lesen nur, bis du mehr erlaubst:

- **Meine Arbeit ändern**: Teams, Konfigurationen, Markierungen und
  Einstellungen. Eine Sicherung macht es rückgängig.
- **Im Spiel handeln**: verkaufen, ausrüsten, Bildschirme öffnen, Kämpfe
  starten. Jede Aktion fragt dich zuerst.
- **Spiel direkt lesen**: im laufenden Spiel lesen.

**Kopieren für** kopiert, was jeder Agent braucht, samt
Passwort.

### Beispiel: ein Agent baut einen Plan für Chimäre oder Hydra

Ein Agent kann den Kampfplan und das Kampfziel eines Teams schreiben. Er
probiert sie an Kopien eines echten Kampfes aus. Er ändert sie, bis sie
klappen. Füge eine Anfrage wie diese ein und fülle die Klammern aus:

> Mein Team "[Teamname]" spielt die Chimäre auf [Schwierigkeit]. Baue einen
> Kampfplan und ein Kampfziel für diese Proben: [zum Beispiel: Widder, Löwe,
> Viper Probe #2, #3]. Lies zuerst das Team, die Fähigkeiten der Champions
> und den Text jeder Probe. Starte einen Kampf bei der Chimäre und behalte
> ihn für Kopien. Gib ihn dann auf. Nimm nie ein Ergebnis an: Annehmen gibt
> den Schlüssel aus. Probiere Pläne an Kopien dieses Kampfes. Sag nach jedem
> Versuch, welche Proben er geschafft hat und welche nicht. Die Chimäre nimmt
> jede Form zweimal an. Schaffe die meisten Proben einer Form beim ersten Mal
> und den Rest beim zweiten Mal. Setze eine Notiz an jede Fähigkeitspriorität
> und jede Regel. Die Notiz sagt, für welche Probe sie ist. Das Kampfziel gibt
> einen Kampf auf, sobald er die Proben nicht mehr schaffen kann. Es stoppt
> ohne Annehmen, sobald alle geschafft sind. Ich nehme es selbst an. Ändere
> die Ausrüstung nur, wenn ich es sage. Nimm am Ende jede Fähigkeitspriorität
> heraus, die nicht hilft.

Bei der Hydra frage nach dem meisten Schaden statt nach Proben. Auch ein Ergebnis
der Hydra gibt seinen Schlüssel erst aus, wenn es angenommen wird.

Kopien kosten nichts. Mit dem Vorausspielen gibt die App einen Kampf früh auf,
der sein Ziel nicht schaffen kann. Der nächste Kampf startet sofort. Plane
viele Versuche ein: Das Glück im Kampf entscheidet, welche Proben ein Plan
schafft.

## Einstellungen

Einstellungen speichern sich, während du sie änderst. **Zurücksetzen** oben
setzt jede Einstellung zurück. Es fragt zuerst. Die Einstellungen stehen auf
vier Reitern: **App**, **Funktionen**, **Kampf-KI** und **Listen & Ansichten**.
**Einstellungen suchen…** neben **Zurücksetzen** sucht in allen vieren. Es
zeigt nur die Karten, auf denen die Worte stehen, und markiert die Worte dort.
Eine Einstellung gilt für jedes Konto. Nur die Karte **Markierungen** gilt für
jedes Konto einzeln. Ihr Kopf zeigt den Namen des Kontos.

**Spiel & Start**

- **Wie das Spiel startet**: **Normal (Standard)** schreibt nichts in den
  Spielordner. Die andere Wahl ist nur für die Entwicklung.
- **Spielordner** und **Plarium Play**: wo das Spiel und sein Launcher
  liegen. Ein leeres Feld findet sie selbst.
- **Verbindungsdateien**: wo die Dateien der Spielverbindung liegen.
- **Spiel mit der App starten**: Mit einem laufenden Spiel verbindet sich die
  App. Gibt es eine neuere Version der App, wartet der Start bis zu einer
  Minute auf deine Antwort.

**Updates**: Mit **Nach neuen Versionen suchen** sucht die App beim Start und
alle 6 Stunden. Sie sendet nichts über dich oder dein Konto. **Jetzt suchen**
sucht sofort. Dort steht auch eine Version, die du übersprungen hast.

**Sprache & Aussehen**: **Sprache** für den eigenen Text der App.
**Uhrzeit** und **Zahlen** stehen am Anfang auf **Wie die Sprache**.
**Uhrzeit** wählt **12 Stunden** oder **24 Stunden** für jede Uhrzeit der
App; im deutschen Datum steht der Tag immer zuerst. **Zahlen** wählt, wie
jede Zahl geschrieben wird: 1,234.5, 1.234,5 oder 1 234,5. **Design** wählt das Aussehen: **Marine**, **Dämmerung**, **Pergament** oder **Nebel**. Es gilt sofort. Die Farbenblind-Farben wirken in jedem Design. Die Seite des Sellfile Creators und exportierte Videos behalten ihr eigenes Aussehen. **Farbenblind-Farben** ändert die Farben, die besser von schlechter
unterscheiden: **Üblich**, **Rot-Grün** oder **Blau-Gelb**. **Leiste ausblenden**: nie, auf der Seite des Creators oder auf jeder Seite. Zeige auf
den Namen der App, um sie zurückzuholen. **Ressourcen in der Seitenleiste
zeigen** zeigt oder verbirgt die Ressourcen unter den Seiten. Am Anfang ist
es aus. Diese Einstellungen bleiben auf diesem PC.

**Spielverbindung**: **Verbindungsport**. Er gilt nach einem Neustart.

**Spielnamen** sagt, in welcher Sprache die eigenen Namen des Spiels
stehen. Namen von Champions, Fähigkeiten, Sets, Effekten, Werten und Orten
folgen der Sprache des Spiels. Die **Sprache** der App ändert sie nicht. Die
App liest die Namen einmal pro Sprache aus dem Spiel. Nach einem Spiel-Update
liest sie sie neu. Bis dahin zeigt sie englische Namen. **Namen neu lesen**
liest sie jetzt.

**Sellfile Creator**: **In Seitenleiste anzeigen**, **Vereinfacht
öffnen** (eine Vorlage wählen, ein Sellfile bekommen) und **Beim Start
laden**. **Creator versorgen** mit seinem **Übergabe-Port**. **Creator
zurücksetzen** leert alles, was der Creator gespeichert hat.

**Agentenzugriff**: die Schalter oben, **Port**, **Passwort** mit **Neues
erzeugen** und **Chatfenster**. Ist das Chatfenster an, öffnet **Chat** es
aus der Seitenleiste.

**Champion-Werte**: **eHP zeigen gegen** ist die DEF-Ignorierung des
Angreifers, von der eHP ausgeht. **GEN gezeigt für** und **WID gezeigt für**
sind die Chance, für die die gezeigte Zahl gilt. **Übrige Seelen nach** sagt,
wie viele Tage zurück der Kampf eines Exemplars zählt. So lange nennt die
Ansicht **Seelen** eine Seele nicht übrig.

**Arena**: wie die Arena-Schritte ihre Siegchance aus vergangenen Kämpfen
lernen. **Alte Kämpfe abwerten** halbiert das Gewicht eines Kampfes
nach so vielen Tagen. **Lernen ab** lässt ältere Kämpfe nicht mehr zählen.
Die Seite **Arena-Statistik** zeigt sie weiter. Außerhalb dieser Seite lesen
der Hinweis eines Gegners und die Spalte **Arena** im Optimizer die Kämpfe
genauso.
**Neue Ausrüstung ab** ist die Änderung der Stärke, ab der ein Gegner neue
Ausrüstung hat. Am Anfang sind es 5%. Ein gemiedener Gegner wird dann sofort
wieder versucht. Ein Sieg gegen ihn zählt nicht mehr.
**Meta geändert am** ist der Tag, an dem sich die Meta der Arena zuletzt
geändert hat. Am Anfang ist es der 2026-12-09. Kämpfe davor zählen mit dem
Anteil, den **Ältere Kämpfe zählen** setzt. Am Anfang sind es 25%. Bei 0%
zählen sie nicht mehr. Gemerkte Siege, Ausrüstung von Gegnern und Bans in der
Live-Arena zählen genauso. So fängt nichts von vorn an. Leere den Tag, damit
jeder Kampf voll zählt.
**Testkämpfe zählen** lässt die Testkämpfe der Belagerung die Siegchance
lehren. Aus bleiben sie draußen. Die Seite **Arena-Statistik** übernimmt eine
Änderung, wenn sie das nächste Mal öffnet.

**Bester Zug**: wie eine BEST-Fähigkeitspriorität ihren Fähigkeitseinsatz
wählt. Gegen andere Spieler sucht sie keinen. **Zeit pro Zug im PvE** sagt,
wie lange sie Fähigkeitseinsätze probieren darf, von 3 s bis 120 s. Das gilt
für jedes Ziel außer dem meisten Schaden. Übrige Zeit lässt sie ein paar Züge weiter schauen. Der
Kluftverschlinger hat eine Zuguhr von 10 s. Dort hört Bester Zug 3,5 s
davor auf. Er zielt dort auf den meisten Schaden und schaut über die Zeit
hinaus nur einen Zug voraus: Die **Mindesttiefe** gilt dort nicht. Mit mehr Zeit spielt der Kampfplan den Rest jedes Kampfes statt
des Auto-Modus des Spiels. Zielt Bester Zug auf den schnellsten Sieg, behält
er die Fähigkeitseinsätze, die er vorausgesehen hat. Er spielt sie ohne neuen
Versuch, solange der Kampf so läuft wie gesehen. Lief die Zeit vor dem Ende
des Kampfes ab, spielt er nur die erste Hälfte davon. Dann probiert er von
dort neu.

Die Tabelle unten zählt nur, wenn Bester Zug auf den meisten Schaden zielt.
Jede Spalte ist eine Art, nach Schaden zu suchen, mit eigener **Zeit pro
Zug**. Zwei kommen mit der App, **Schnell** und **Tief**. Du kannst sie nicht
ändern. **Bester Zug spielt** wählt die Spalte, die gilt. Das Menü des
Gehirns auf der Seite **Kampf** wählt sie auch. **Kopie hinzufügen** daneben
fügt eine Kopie dieser Spalte hinzu, die du ändern kannst. Benenne deine
eigene in ihrer Überschrift um. **Im Menü** lässt eine Spalte aus dem Menü
des Gehirns heraus. **Entfernen** nimmt eine deiner eigenen weg. Bester Zug
probiert jeden Fähigkeitseinsatz deiner Champions einen Zug tief, dann zwei,
dann drei. **Mindesttiefe** sagt, wie tief er immer schaut, auch über **Zeit
pro Zug** hinaus. Jeder Zug mehr dauert etwa viermal so lange.
**Höchsttiefe** stoppt ihn früher, auch mit übriger Zeit. **Weiter schauen
mit** spielt nach dem letzten geprüften Zug noch ein paar Züge. Ihr Schaden
zählt auch. So zählt ein Buff oder Debuff, der sich erst später lohnt.
**Beste Fähigkeit** spielt deine Züge mit dem Fähigkeitseinsatz, der am
meisten Schaden macht. **Auto** lässt den Auto-Modus des Spiels sie
spielen. **Weiter schauen um** sagt, wie viele Züge. **Sortieren nach**
wählt, was gewinnt. **Verursachter Schaden** zählt die geprüften Züge.
**Schaden bis zum Ende** zählt dazu, was dasselbe Tempo bis zum Zuglimit des
Kampfes verursachen würde. Ein Team, das tot ist, verursacht nichts mehr.
**Einsätze pro Suche** sagt, wie viele Fähigkeitseinsätze Bester Zug spielt,
bevor er neu schaut. Mit **vom Ende** spielt er alle gefundenen außer so
vielen, mindestens einen. **Einsätze filtern** lässt
Fähigkeitseinsätze weg, die den besten gefundenen nicht mehr einholen. Dabei
kann ein Buff oder Debuff wegfallen, der sich erst spät lohnt. Eine höhere
Zahl lässt weniger davon weg. Es geht nur mit **Verursachter Schaden**.

**Bäume von Bester Zug aufzeichnen** behält zu jedem Kampf jeden
Fähigkeitseinsatz, den Bester Zug in jedem seiner Züge probiert hat. **Bäume
von Bester Zug** auf der Seite **Kampf** öffnet sie in einem eigenen
Fenster, einen Zug nach dem anderen. Jede Zeile ist ein Fähigkeitseinsatz.
Darunter stehen die Einsätze, die danach probiert wurden. Die Linie, die
Bester Zug gespielt hat, ist offen und markiert. Klicke auf eine andere
Zeile, um ihre Linie neben der gespielten zu sehen. Ein Zug, der auf
den meisten Schaden zielt, zeigt einen Reiter pro Tiefe. Jede Zeile sagt, was der
Einsatz verursacht hat, was die Linie bisher hat und was die Linie wert ist.
Ein Zug, der auf den Sieg zielt, zeigt die Linien, die bis zum Ende des Kampfes
gespielt wurden, und wie jede endete. Die Bäume zählen zum
Platz, den deine aufgezeichneten Kämpfe belegen. Sie gehen mit ihrem Kampf.
**Für Bäume tiefer schauen** lässt Bester Zug ohne **Zeit pro Zug** noch
einmal nach Schaden suchen, eine Tiefe weiter. Züge dauern dann viel länger.
Die Bäume zeigen, was die Zeit abgeschnitten hat. Der gespielte Zug bleibt
derselbe.

Darunter steht, was ein Kampfzustand für Bester Zug wert ist. Dieser Teil
zählt, wenn er auf den schnellsten Sieg zielt. Die App lernt jede Gewichtung aus deinen aufgezeichneten Kämpfen. Die
Gewichtung sagt, wie viel etwas zählt. Eine Zahl, die du eingibst, ersetzt die gelernte.
**Gelerntes Gewicht nutzen** geht zurück. **Alte Kämpfe abwerten** und
**Lernen ab** gelten wie bei **Arena**.

**Champion-Listen**: **Standardmäßig zeigen** (Haupthöhle, Reservehöhle)
und die Ansicht, mit der jede Liste öffnet: **Seite Champions**,
**Champion-Auswahl**, **Seite Teams**. **Kopien unterscheiden** gibt Exemplaren
eines Champions eine Nummer, etwa Kael II. **Zurücksetzen** nummeriert alle neu.

**Optimizer-Läufe**: **Beste behalten** Builds pro Lauf. **Auto-Abschluss nach** so vielen Sekunden ohne besseren Build.
**Prozessorkerne** ändert nur das Tempo. **Verlauf behalten** Läufe.
**Namenlose Teams behalten**.

**Gegner**: die benannten Gegner, die der Optimizer anbietet. **Standards**
ist das, womit eine neue Gegner-Karte startet. Nicht genannte Werte fallen
darauf zurück. **Startet bei** füllt es aus einem Gegner. Ohne Haken bei
**Anzeigen** ist ein Gegner ausgeblendet. **Entfernen** löscht einen, den du hinzugefügt hast.
**Gegner hinzufügen** fügt einen hinzu. Die drei mitgelieferten Gegner sind
fest.

**Markierungen**: **Auto-Markierung** lässt einen fertigen Lauf die Teile
seiner besten Builds markieren. 0 ist aus. **Nie verkaufen** und **Nie
verbessern** listen die Markierungen, die ein Teil zurückhalten. **Verwalten**
öffnet den Editor für Markierungen. Markierungen gehören zum Konto.

**Ausrüstungslisten**: **Artefakte / Schmuck** lässt die Buttons der
Familien auf der Seite Ausrüstung **Zusammen** oder **Einzeln** arbeiten.
**Sellfile-Regel** zeigt den Namen der Regel auf jeder Karte. **Ausrüstung sichern** fragt, bevor ein Teil aus der gespeicherten Ausrüstung
eines Teams zum Verkauf angehakt wird. **Spiegeln** und ein Farm-Lauf
verkaufen so ein Teil dann nie. Am Anfang ist es an. **Nur Ausgewählte hält
ohne Haken** sagt, wie viele Sekunden eine Zeile ohne Haken bleibt, von 0 bis
10. Bei 0 verschwindet sie sofort.

**Kämpfe**: **Zeit zwischen Kämpfen** setzt die Sekunden vom Start eines
Kampfes bis zum Start des nächsten, von 0 bis 600. Eine Farm, eine Routine, die
Seite Kampf und eine Wiederholung halten sie alle ein. Dauerte ein Kampf länger,
startet der nächste sofort. Am Anfang sind es 5.

**Sicherung**: siehe unten.

## Sicherung und zwei PCs

Die Karte **Sicherung** hält deine Arbeit in einem Ordner. Das sind Teams,
Konfigurationen, Vorlagen, Markierungen, gespeicherte Filter, das Sellfile,
Einstellungen, Verlauf und aufgezeichnete Kämpfe. Champions und Ausrüstung
bleiben beim Spiel.

- **Sicherungsordner**: wo deine Arbeit liegt. Leer ist der eigene Ordner der
  App. Ein geteilter Ordner (OneDrive, Dropbox, eine Netzwerkfreigabe)
  erreicht deinen anderen PC. Stelle dort denselben Ordner ein. Wechselst du
  den Ordner, bietet die App an, deine Arbeit zu verschieben.
- **Arbeit dort speichern** hält den Ordner aktuell. **Jetzt sichern**
  schreibt sofort eine Sicherung.
- **Neuere Arbeit wartet**: **Mich fragen**, **Automatisch laden** (nach
  einer Sicherung des jetzigen Stands) oder **Ignorieren**.
- **Wiederherstellen…** holt deine Arbeit aus dem Ordner zurück, aus einer
  früheren Sicherung oder aus einer Datei. Vorher speichert die App eine
  Sicherung des jetzigen Stands. Ziehst du eine Sicherungsdatei auf das
  Fenster, fragt die App dasselbe.
- **Aufgezeichnete Kämpfe**: **Behalten** hält sie im Backup-Ordner. Ist es
  aus, löscht die App sie beim Schließen. **Die letzten behalten** sagt, wie
  viele. **Höchstens belegt** begrenzt den Speicherplatz. Die ältesten gehen
  zuerst.
  **Vergessen nach**: Hat das Spiel ein Teil oder einen
  Champion nicht mehr, bleibt sein letzter Einsatz so viele Tage.
  **Was Routinen taten, behalten für**: Was jeder Schritt einer Routine
  gesagt hat, wird nach so vielen Tagen gelöscht. Am Anfang ist es ein Jahr.
  Arena-Kämpfe bleiben.
  **Farm-Läufe behalten**: Ein Lauf im Verlauf der Seite Farm wird nach
  so vielen Tagen gelöscht. Am Anfang sind es 60. Seine Liste der Ausrüstung
  geht mit.

Spiele immer nur auf einem PC. Wer zuletzt speichert, gewinnt. Haben beide
PCs seit der letzten Übergabe gearbeitet, bleibt von jedem Ding die neuere
Fassung. Ältere Sicherungen werden ausgedünnt. Der letzte Tag bleibt ganz.
Dann eine pro Tag für zwei Wochen. Dann eine pro Woche für zwei Monate. Dann
eine pro Monat.

## Mehrere Konten gleichzeitig

Zwei oder mehr Spiele können nebeneinander offen sein. Die App spielt und
liest jedes für sich.

1. Öffne das Kontomenü. Klicke neben einem Konto, das nicht im Spiel ist, auf
   den Startknopf. Für ein Konto, das die App noch nicht kennt, klicke auf
   **Weiteres Konto starten**.
2. Plarium Play schließt sich und öffnet sich neu. Offene Spiele laufen weiter.
3. Beim ersten Mal wählst du das Konto in Plarium Play und startest dort das
   Spiel. Die App merkt sich das Profilbild und macht das ab dann für dich.

Findet die App das Konto nicht, bittet sie dich, es zu wählen. Das passiert,
wenn du sein Bild geändert hast oder zwei deiner Konten dasselbe haben. Willst
du das Konto jedes Mal selbst wählen, nimm **Weiteres Konto starten**.

Ist das Spiel offen, zeigt die App sein Konto. Im Kontomenü hat jedes Konto im
Spiel einen grünen Punkt.

- Ein Fenster: Klicke auf ein Konto, um das Fenster auf sein Spiel
  umzustellen.
- Ein Fenster für jedes Konto: Der erste Knopf neben einem Konto im Spiel
  öffnet es in einem eigenen Fenster. Beide Fenster spielen und suchen
  gleichzeitig.

Solange in einem Fenster etwas läuft, bleibt es bei seinem Konto. Das andere
Konto öffnet sich dann in einem eigenen Fenster. Schließt du ein Fenster, in
dem etwas läuft, läuft es unsichtbar weiter. Klicke im Menü auf sein Konto, um
es zurückzuholen. Das Spiel bleibt offen, wenn du ein Fenster schließt.

Jedes Fenster hat seinen eigenen Sellfile Creator für sein Konto. Agenten
arbeiten mit dem Konto des Hauptfensters.

## Ein Konto an jemanden schicken

Wer dir hilft, kann sich dein Konto in der eigenen App ansehen. Öffne oben
rechts das Kontomenü. Der Pfeil neben einem Konto öffnet den Export.
**Exportieren** speichert eine Zip-Datei in `Downloads\Rüstmeister`.

- **Konto** und **App-Einstellungen** sind immer in der Datei. Das sind
  Champions, Ausrüstung, Teams, Konfigurationen, Tags und Optimizer-Läufe.
- **Arena-Bilanz** enthält die Namen deiner Gegner. Nimm den Haken weg, um sie
  auszulassen.
- **Protokolle** zeigen, was die App in den letzten Tagen getan hat.
- **Aufgezeichnete Kämpfe** sind groß. Setze den Haken nur bei einem Problem in
  einem Kampf.
- **Notiz**: Schreib, was nicht stimmt und bei welchem Champion.

Zugangsschlüssel, Chats, Ordnerpfade und deine anderen Konten sind nie in der
Datei. Schicke sie nur jemandem, dem du vertraust.

Um so eine Datei zu öffnen, klicke im selben Menü auf **Konto importieren…**.
Du kannst die Datei auch auf das Fenster ziehen. Die App zeigt zuerst, was in
der Datei ist. **Name hier** ist der Name, den das Konto in deiner App bekommt.
Deine eigenen Konten und Einstellungen bleiben, wie sie sind. Ein importiertes
Konto ist nicht in deinen Sicherungen. Der Ordner-Knopf daneben öffnet seine
Protokolle und Kämpfe. Auf der Kampf-Seite öffnet **Aus Datei importieren…** so einen Kampf.
Der Papierkorb entfernt das Konto und seine Dateien.

## Das Porträt eines Champions

Zeige auf das Porträt eines Champions, um seine Champion-Karte zu sehen. Jede
Karte öffnet mit demselben Kopf: Bild, Element, Rolle, Name und Fraktion.
Danach folgt, was die App über den Champion dort weiß, wo das Porträt steht:

- Ein Porträt aus einem Kampf zeigt, was dieser Kampf aufgezeichnet hat:
  Ausrüstung, Werte, Fertigkeiten, Segen und Relikt.
  Hat ein Kampf nur die Sets behalten, zeigt die Karte leere Slots mit den
  Sets. Hat ein Kampf nur Werte behalten, zeigt sie die Werte.
- In einem laufenden Kampf zeigt das Brett jeden Champion so, wie der Kampf
  begann. Die Zugreihenfolge zeigt sie so, wie sie jetzt sind.
- Gehört das Porträt zu einem deiner Teams, zeigt die Karte die gespeicherte
  Ausrüstung des Teams neben der jetzigen Ausrüstung. Trägt der Champion die
  gespeicherte Ausrüstung, zeigt die Karte nur die jetzige.
- Ein Routine-Schritt zeigt die Ausrüstung, in der seine Champions kämpfen.
  Rüstet ein Schritt die gespeicherte Ausrüstung aus, zeigt er sie neben der
  jetzigen. Behält ein Schritt die Ausrüstung, zeigt er die jetzige.
- Ein Gegner aus der Arena zeigt den Durchschnitt dieses Champions aus allen
  deinen Kämpfen. Ein Kampf zählt dafür einen Tag, nachdem er gespielt wurde.
  Ein Porträt aus der Live-Arena zählt nur Kämpfe der
  Live-Arena. In einer Gruppe von Champions zeigt jeder abweichende Wert auch
  den üblichen. Eine Zeile für einen Build zeigt nur diesen Build. Die Karte
  zeigt die Tage des ersten und des letzten dieser Kämpfe.
- Ein gespeicherter Arena-Kampf vom letzten Tag oder ohne Zahlen zeigt den
  Durchschnitt der Arena.
- Ein Champion einer Stufe zeigt sich so, wie die Stufe ihn hat.
- Jeder andere zeigt nur den Kopf.

Worte dazu, wo das Porträt steht, stehen über der Karte. Rechtsklicke auf ein
Porträt deiner eigenen Champions für sein Menü.

## Eine Geste für "alle"

Strg-Klicke auf ein Steuerelement, das Geschwister hat. Jedes Geschwister
bekommt denselben Zustand. Ein Rechtsklick öffnet sein Menü mit **Nur
dieses** und **Alle**. Set-Überschriften, Haken der Warteschlange,
Wert-Auswahlen und Filterzeilen machen das. Der Hinweis sagt es.

## Namen

Ein neues Team, eine Gruppe, ein gespeicherter Filter, eine Konfiguration,
eine Routine, eine Markierung, ein Gegner oder eine benannte Bedingung bekommt
sofort einen ausgedachten Namen. Der Würfel im Namensfeld würfelt einen
anderen. Seine Worte passen zum Ding: Ein gespeicherter Filter ist ein
"Sieb", eine Routine "Runden". Manche Würfe sind mit Absicht albern. Dann
leuchtet das Feld. Ein seltener endet auf ㊷. Das ✕ leert das Feld für einen
eigenen Namen.

## Wo deine Dateien liegen

| Was | Wo |
| --- | --- |
| Einstellungen | `%APPDATA%\ruestmeister\config.toml` |
| Kontodaten, aufgezeichnete Kämpfe, aus dem Spiel gelernte Champions und Namen | `%APPDATA%\ruestmeister\` |
| Das Programm selbst | `%LOCALAPPDATA%\Rüstmeister\` |
| Dateien der Spielverbindung | `%LOCALAPPDATA%\ruestmeister\bridge-runtime\` |
| Bilder aus dem Spiel | `%LOCALAPPDATA%\ruestmeister\pictures\` |
| Chats | `%APPDATA%\ruestmeister\chats\` |
| Fensterdaten, geladene Chat-Modelle | `%LOCALAPPDATA%\ruestmeister-webview\` |
| Exportierte Videos und Konten | `Downloads\Rüstmeister\` |
| Dateien importierter Konten | `%APPDATA%\ruestmeister\imported\` |

Deinstallieren entfernt das Programm. Lösche die Ordner oben, um auch deine
Arbeit zu entfernen.

## Wenn etwas nicht geht

- Die Lampe **Spiel** bleibt rot: Schließe Raid ganz und klicke wieder auf
  **Spiel starten**.
- Raid öffnet mit einem Angebot oder einer Werbung: Schließe sie im Spiel.
  Die App wartet.
- Etwas sieht veraltet aus: Das Spiel steht auf einem Ladebildschirm. Warte,
  bis er vorbei ist.
- Welche Version habe ich: Klicke oben in der Seitenleiste auf den Namen der
  App.

## Was das ist

Rüstmeister ist persönliche Software. Es ist kein Produkt von Plarium, und
Plarium hat es nicht empfohlen. Es kommt ohne Gewährleistung. Siehe
`DISCLAIMER.txt` neben dem Programm.
