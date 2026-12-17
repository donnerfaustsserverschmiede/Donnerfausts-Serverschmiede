# Donnerfausts-Serverschmiede
Die Discord-Techniker mit Herz

## Entwicklerzentrale
Unter /admin befinden sich getrennte Master-Bereiche für Mafivera und Axt & Klaue. Axt verwaltet technische und redaktionelle Daten in fünf additiven D1-Tabellen. Die Master-Spielerübersicht liest registrierte Spielernamen und Registrierungsdaten direkt aus der bestehenden Spieldatenbank (AXT_DB), ohne Konten zu ändern oder Zugangsdaten abzurufen. Keine Zugprotokolle. Regelentwürfe bleiben private Entwürfe. Der Spielserver liest die Live-Konfiguration über /api/game-config/axt-und-klaue (Service-Binding WEBSITE). /api/game-status/axt-und-klaue prüft den Spielserver über AXT_GAME und unterscheidet Erreichbarkeit von bestätigter Live-Steuerung. Wartungsmodus und Online-Modusfreigaben sperren ausschließlich neue Online-Partien; laufende und lokale Partien bleiben erhalten. Die Entwicklerzentrale zeigt nur summierte Online-Partiezahlen ab Beginn der Erfassung. Veröffentlichungen werden aus dem bestehenden GitHub-Release-Kanal gelesen.

Die beiden Entwicklertools erscheinen direkt in /admin als aufklappbare, gleichursprüngliche eingebettete Oberflächen. Keine externe Navigation erforderlich. Die Master- und Mafivera-Entwicklerprüfungen bleiben unverändert; nur die expliziten Embed-Routen gestatten Frames vom eigenen Ursprung.

## Mafivera: einmalige Serverkonfiguration
Keine zweite Browser-Anmeldung. Der Worker prüft das Website-Masterkonto für jede Mafivera-RPC und verwendet eine serverseitige, regulär per Passwort authentifizierte Mafivera-Entwicklersitzung. Einmalig MAFIVERA_DEVELOPER_PASSWORD als Cloudflare-Secret setzen; MAFIVERA_DEVELOPER_EMAIL nur wenn die Adresse vom Website-Master abweicht. Niemals Zugangsdaten ins Repository schreiben. Ohne Secret bleibt der Bereich gesperrt und zeigt einen kompakten Verbindungsstatus. Supabase-Token werden verschlüsselt in D1 gespeichert und nicht an den Browser ausgegeben. Keine Änderung der bestehenden Supabase-Rollen oder Passwortprüfungen.



## Spieler und Download-Kennzahlen (Portal 2.9.6)

- Axt: geschützte, lesende Spielersuche mit 30 Ergebnissen pro Seite; neue aktuell bestehende Konten der letzten 24 Stunden werden anhand des Datenbank-Zeitstempels ermittelt.
- GitHub: Summe der APK-Downloadzähler aller noch verfügbaren veröffentlichten Android-Releases von Axt. Keine Manifest-, ZIP- oder Inhaltsupdates.
- itch.io: autorisierte Projekt-Downloadzähler für Mafivera und, sobald vorhanden, Axt. Setze im Cloudflare-Worker als Secret `ITCH_API_KEY` (alternativ bestehendes `BUTLER_API_KEY`). Standard-Projektadressen: https://tdonnerfaust.itch.io/mafivera und https://tdonnerfaust.itch.io/axt-und-klaue; bei abweichender Adresse kann `MAFIVERA_ITCH_URL` bzw. `AXT_ITCH_URL` gesetzt werden. Keine Schlüssel im Repository.
- Ein Cron-Trigger speichert alle 15 Minuten ausschließlich die kumulativen Zahlen in der Website-D1. Der 24-Stunden-Wert entsteht aus zwei Messungen desselben Quell-Zählers im Abstand von 24 Stunden. Fehlende Messwerte und Zähler-Resets werden als nicht verfügbar angezeigt; historische Downloads ohne Quelle oder Zeitreihe sind nicht rekonstruierbar. Quellen und Stand werden angezeigt; Summe verfügbarer Quellen, keine eindeutigen Spieler oder Installationen.
- Die Daten sind nur über die bestehenden Master-geschützten Entwickler-API-Routen abrufbar. D1-Änderungen sind additiv, keine Änderung der App oder der Spielerdaten.

### Axt & Klaue: Ingame-Spielerverwaltung
Unter Axt & Klaue → Spielerverwaltung kann der Website-Master Moderator- und Administratorrollen vergeben/entziehen, Chat-Timeouts und Kontosperren verhängen/aufheben. Der fest gebundene Ingame-Master ThorsonDonnerfaust ist vor Rollenänderungen und Sanktionen geschützt. Maßnahmen benötigen eine Begründung und werden gemeinsam mit dem Ingame-Verwaltungsprotokoll in Audit Log angezeigt. Webseite und Spiel verwenden dieselbe D1-Ereignistabelle; jede erfolgreiche Maßnahme ist gleichzeitig ein persistenter Auditeintrag. Löschung eines Spielerkontos anonymisiert dessen personenbezogene Angaben in bereits vorhandenen Moderationsereignissen.

### Axt & Klaue auf Android, iOS und PC
Die öffentliche Spiele-Unterseite bietet Android über itch.io, die installierbare iPhone-/iPad-Web-App (Safari) und direkten Browserstart am PC ohne Installationsangebot. Die Web-Einstiege verwenden dieselbe Produktions-Spieladresse und damit dieselbe Konten- und Mehrspieler-Infrastruktur wie Android.

Öffentliche Startlinks: `/axt-und-klaue` (Browser) und `/axt-und-klaue/ios` (Safari-Web-App). Beide sind feste 302-Weiterleitungen zur bestehenden Spieladresse. Die neue Spieladresse https://axt-und-klaue.donnergardfollowers.workers.dev/ ist nach der Weiterleitung in der Browser-Adressleiste sichtbar; es werden keine Parameter, Sitzungsdaten oder fremden Ziele übernommen. So bleiben bestehende Android-Clients und der gemeinsame Spielserver unverändert.

### Aktive Spieler (24 Std.)
Die Axt-&-Klaue-Entwicklerzentrale zeigt in Übersicht und Statistiken eindeutige Spielerkonten mit bestätigter Vordergrund-Aktivität während der letzten 24 Stunden. Sie liest dafür ausschließlich die gemeinsame Axt-D1-Datenbank. Wiederholte Starts und mehrere Geräte desselben Kontos werden nicht doppelt gezählt; keine Rückrechnung und keine Vermischung mit Erstinstallationen oder Neuregistrierungen. Fehlende Datenbankverbindung ergibt „Nicht verfügbar“. Vollständig offline laufende Clients können erst bei einer erreichbaren Aktivitätsmeldung erfasst werden.
