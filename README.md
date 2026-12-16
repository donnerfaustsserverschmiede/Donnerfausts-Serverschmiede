# Donnerfausts-Serverschmiede
Die Discord-Techniker mit Herz

## Entwicklerzentrale
Unter /admin befinden sich getrennte Master-Bereiche für Mafivera und Axt & Klaue. Axt verwaltet ausschließlich technische und redaktionelle Daten in fünf additiven D1-Tabellen; keine Spielerkonten oder Zugprotokolle. Regelentwürfe bleiben private Entwürfe. Der Spielserver liest die Live-Konfiguration über /api/game-config/axt-und-klaue (Service-Binding WEBSITE). /api/game-status/axt-und-klaue prüft den Spielserver über AXT_GAME und unterscheidet Erreichbarkeit von bestätigter Live-Steuerung. Wartungsmodus und Online-Modusfreigaben sperren ausschließlich neue Online-Partien; laufende und lokale Partien bleiben erhalten. Die Entwicklerzentrale zeigt nur summierte Online-Partiezahlen ab Beginn der Erfassung. Veröffentlichungen werden aus dem bestehenden GitHub-Release-Kanal gelesen.

Die beiden Entwicklertools erscheinen direkt in /admin als aufklappbare, gleichursprüngliche eingebettete Oberflächen. Keine externe Navigation erforderlich. Die Master- und Mafivera-Entwicklerprüfungen bleiben unverändert; nur die expliziten Embed-Routen gestatten Frames vom eigenen Ursprung.

## Mafivera: einmalige Serverkonfiguration
Keine zweite Browser-Anmeldung. Der Worker prüft das Website-Masterkonto für jede Mafivera-RPC und verwendet eine serverseitige, regulär per Passwort authentifizierte Mafivera-Entwicklersitzung. Einmalig MAFIVERA_DEVELOPER_PASSWORD als Cloudflare-Secret setzen; MAFIVERA_DEVELOPER_EMAIL nur wenn die Adresse vom Website-Master abweicht. Niemals Zugangsdaten ins Repository schreiben. Ohne Secret bleibt der Bereich gesperrt und zeigt einen kompakten Verbindungsstatus. Supabase-Token werden verschlüsselt in D1 gespeichert und nicht an den Browser ausgegeben. Keine Änderung der bestehenden Supabase-Rollen oder Passwortprüfungen.

