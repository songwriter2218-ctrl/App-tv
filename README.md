# SkyQ per Android (telefono/tablet + Android TV)

1. Apri la cartella con Android Studio (File > Open) e attendi il Gradle Sync.
2. Telefono: collega il cellulare con Debug USB attivo e premi Run.
   Android TV/box: abilita il debug ADB, `adb connect IP_TV` e premi Run.
3. APK da installare: Build > Build APK(s) -> app/build/outputs/apk/debug/app-debug.apk

- Interfaccia e logica: app/src/main/assets/www/ (app.js = tua app, android.js = adattamento Android)
- Riproduzione: ExoPlayer (Media3) in MainActivity.kt
