package com.personal.myiptv

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView

@OptIn(UnstableApi::class)
class MainActivity : Activity() {

    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var playerView: PlayerView
    private var player: ExoPlayer? = null

    // stato letto da JavaScript (aggiornato sul thread principale)
    @Volatile private var pos = 0L
    @Volatile private var dur = 0L
    @Volatile private var paused = true

    private val handler = Handler(Looper.getMainLooper())
    private val ticker = object : Runnable {
        override fun run() {
            player?.let {
                pos = it.currentPosition
                val d = it.duration
                dur = if (d == C.TIME_UNSET) 0L else d
                paused = !it.playWhenReady
            }
            handler.postDelayed(this, 500)
        }
    }

    private val frame by lazy {
        GradientDrawable().apply {
            setColor(Color.TRANSPARENT)
            setStroke((3 * resources.displayMetrics.density).toInt(), 0xFF5D8BFF.toInt())
        }
    }

    inner class Bridge {
        @JavascriptInterface
        fun exit() = runOnUiThread { finish() }

        @JavascriptInterface
        fun load(url: String) = runOnUiThread {
            val b = MediaItem.Builder().setUri(url)
            if (url.contains("m3u8", ignoreCase = true)) b.setMimeType(MimeTypes.APPLICATION_M3U8)
            player?.apply {
                setMediaItem(b.build())
                prepare()
                playWhenReady = true
            }
        }

        @JavascriptInterface
        fun play() = runOnUiThread { player?.play() }

        @JavascriptInterface
        fun pause() = runOnUiThread { player?.pause() }

        @JavascriptInterface
        fun stop() = runOnUiThread { player?.apply { stop(); clearMediaItems() } }

        @JavascriptInterface
        fun seek(ms: Double) = runOnUiThread {
            pos = ms.toLong()
            player?.seekTo(ms.toLong())
        }

        @JavascriptInterface
        fun state(): String = "$pos|$dur|${if (paused) 1 else 0}"

        /** Posiziona il player (pixel dello schermo). top=true: sopra la pagina (anteprima), false: sotto (schermo intero). */
        @JavascriptInterface
        fun place(x: Double, y: Double, w: Double, h: Double, top: Boolean, visible: Boolean) = runOnUiThread {
            val lp = FrameLayout.LayoutParams(w.toInt().coerceAtLeast(1), h.toInt().coerceAtLeast(1))
            lp.leftMargin = x.toInt()
            lp.topMargin = y.toInt()
            lp.gravity = Gravity.TOP or Gravity.START
            playerView.layoutParams = lp
            playerView.visibility = if (visible) View.VISIBLE else View.INVISIBLE
            if (Build.VERSION.SDK_INT >= 23) playerView.foreground = if (top && visible) frame else null
            val last = root.getChildAt(root.childCount - 1)
            if (top && last !== playerView) {
                playerView.bringToFront()
            } else if (!top && last !== web) {
                web.bringToFront()
                web.requestFocus()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        root = FrameLayout(this)
        root.setBackgroundColor(Color.BLACK)

        // 1) player (sotto)
        playerView = layoutInflater.inflate(R.layout.player_view, root, false) as PlayerView
        playerView.isFocusable = false
        playerView.isFocusableInTouchMode = false
        playerView.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
        playerView.visibility = View.INVISIBLE
        root.addView(playerView)

        val http = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setUserAgent("Mozilla/5.0 (Linux; Android 13) SkyQ")
            .setConnectTimeoutMs(15000)
            .setReadTimeoutMs(20000)
        val p = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(this, http)))
            .build()
        p.addListener(object : Player.Listener {
            override fun onPlayerError(error: PlaybackException) = emit("error")
            override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) emit("ended") }
        })
        playerView.player = p
        player = p

        // 2) pagina web trasparente (sopra)
        web = WebView(this)
        web.setBackgroundColor(Color.TRANSPARENT)
        root.addView(web, FrameLayout.LayoutParams(-1, -1))
        setContentView(root)

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            allowFileAccess = true
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = true // chiamate al server IPTV senza blocchi CORS
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = true
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        }
        val bridge = Bridge()
        web.addJavascriptInterface(bridge, "AndroidBridge")
        web.addJavascriptInterface(bridge, "NativePlayer")
        web.webChromeClient = WebChromeClient()
        web.webViewClient = WebViewClient()
        web.loadUrl("file:///android_asset/www/index.html")
        web.requestFocus()

        handler.post(ticker)
    }

    private fun emit(type: String) {
        web.evaluateJavascript("window.__nativeVideoEvent && window.__nativeVideoEvent('$type')", null)
    }

    private fun sendKey(code: Int) {
        web.evaluateJavascript("window.sendKey && window.sendKey($code)", null)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        when (keyCode) {
            KeyEvent.KEYCODE_BACK -> { sendKey(27); return true }          // Indietro
            KeyEvent.KEYCODE_PROG_YELLOW -> { sendKey(405); return true }  // tasto giallo: guida/elenco
            KeyEvent.KEYCODE_INFO -> { sendKey(457); return true }         // tasto info
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                player?.let { if (it.playWhenReady) it.pause() else it.play() }
                return true
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    @Deprecated("Gesto indietro di Android 13+")
    override fun onBackPressed() { sendKey(27) }

    @Suppress("DEPRECATION")
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
        }
    }

    override fun onStop() { super.onStop(); player?.pause() }
    override fun onPause() { super.onPause(); web.onPause() }
    override fun onResume() { super.onResume(); web.onResume() }

    override fun onDestroy() {
        handler.removeCallbacks(ticker)
        player?.release(); player = null
        web.destroy()
        super.onDestroy()
    }
}
