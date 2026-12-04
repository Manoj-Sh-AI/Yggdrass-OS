package app.yggdras.mobile

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.*
import android.widget.*
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService
import java.time.Instant
import java.util.UUID

// Channel sounds cannot change after creation, so each ringtone change needs a new id.
// v3: the phone's own ringtone (the owner can pick any sound for this channel in Android
// settings); v2's custom chime is retired.
// v4 (2026-11-28, Manoj: "mainly it should vibrate"): a phone-call vibration, one second on,
// one second off, repeated with the ringtone until the call is answered, declined or expires.
private const val CHANNEL = "yggdras-calls-v4"
// Vibrate-only calls (Manoj, 2026-12-04: "even if the sound is 0 it rings loudly"): the same
// call, on a channel with no sound, used when the ring or notification volume is 0 or the
// phone is on vibrate. A channel's sound cannot change after creation, so it is its own.
private const val QUIET_CHANNEL = "yggdras-calls-quiet"
private const val ROUTINE_CHANNEL = "yggdras-routines"
private val RETIRED_CHANNELS = listOf("yggdras-calls", "yggdras-calls-v2", "yggdras-calls-v3")
/** One ring cycle: buzz 1 s, pause 1 s (the shape of a phone call). Repeats from index 0. */
internal val RING_VIBRATION = longArrayOf(0, 1000, 1000)
private const val CLOSED = "app.yggdras.mobile.CALL_CLOSED"
// Missed calls (Manoj, 2026-12-02): one notification that counts them, with Call Back on the
// left and Later on the right. Later hides it and shows it again, quietly, three hours on.
private const val MISSED_CHANNEL = "yggdras-missed-calls"
private const val MISSED_ID = 19451 // 19421: audio service, 19431: app update (YggdrasUpdater)
internal const val MISSED_LATER = "app.yggdras.mobile.MISSED_LATER"
internal const val MISSED_AGAIN = "app.yggdras.mobile.MISSED_AGAIN"
internal const val LATER_MS = 3L * 60 * 60 * 1000
private const val RING = 45000L
private fun notificationId(id: String) = id.hashCode()
@Suppress("UNUSED_PARAMETER")
private fun ringtoneUri(context: Context): Uri = android.provider.Settings.System.DEFAULT_RINGTONE_URI
private val ringAttributes = AudioAttributes.Builder()
  .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
  .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()

/**
 * Whether a call may make a sound: the phone is on sound mode and neither the ring nor the
 * notification volume is 0. Otherwise it vibrates only (vibrate mode, or a volume at 0), and
 * silent mode or Do Not Disturb keep it quiet altogether.
 */
internal fun callMaySound(context: Context): Boolean {
  val audio = context.getSystemService(AudioManager::class.java)
  return audio.ringerMode == AudioManager.RINGER_MODE_NORMAL &&
    audio.getStreamVolume(AudioManager.STREAM_RING) > 0 &&
    audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) > 0
}

/** The vibrate-only call channel: no sound, the phone-call vibration. */
internal fun ensureQuietCallChannel(context: Context) {
  if (Build.VERSION.SDK_INT < 26) return
  val manager = context.getSystemService(NotificationManager::class.java)
  if (manager.getNotificationChannel(QUIET_CHANNEL) != null) return
  val channel = NotificationChannel(QUIET_CHANNEL, "Calls from Yggdras (vibrate only)", NotificationManager.IMPORTANCE_HIGH)
  channel.description = "Used when your ring or notification volume is 0: the call vibrates and shows, without sound."
  channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
  channel.setSound(null, null)
  channel.enableVibration(true)
  channel.vibrationPattern = RING_VIBRATION
  channel.setBypassDnd(false)
  manager.createNotificationChannel(channel)
}

/** One call channel, created natively so the JS side can never create it with other settings. */
internal fun ensureCallChannel(context: Context) {
  if (Build.VERSION.SDK_INT < 26) return
  val manager = context.getSystemService(NotificationManager::class.java)
  for (old in RETIRED_CHANNELS) manager.deleteNotificationChannel(old)
  if (manager.getNotificationChannel(CHANNEL) != null) return
  val channel = NotificationChannel(CHANNEL, "Calls from Yggdras", NotificationManager.IMPORTANCE_HIGH)
  channel.description = "Rings with your phone ringtone for scheduled check-ins."
  channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
  channel.setSound(ringtoneUri(context), ringAttributes)
  channel.enableVibration(true)
  channel.vibrationPattern = RING_VIBRATION
  channel.setBypassDnd(false) // Do Not Disturb decides; the app never overrides it.
  manager.createNotificationChannel(channel)
}

private fun action(context: Context, id: String, which: String): PendingIntent {
  val intent = Intent(Intent.ACTION_VIEW, Uri.parse("yggdras://calls/$id?action=$which"), context, MainActivity::class.java)
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  return PendingIntent.getActivity(context, (id + which).hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
}
private fun stopRing(context: Context, id: String) {
  CallRinger.stop(id)
  context.getSystemService(NotificationManager::class.java).cancel(notificationId(id))
  context.sendBroadcast(Intent(CLOSED).setPackage(context.packageName).putExtra("callId", id))
}
private fun notificationActive(context: Context, id: String) =
  context.getSystemService(NotificationManager::class.java).activeNotifications.any { it.id == notificationId(id) }

/**
 * Rings while the app is open and no push notification is sounding (for example before
 * Firebase is configured), like a phone call: it vibrates on sound and on vibrate mode, and
 * plays the ringtone on sound mode only, at the ring volume. Silent mode and Do Not
 * Disturb keep it quiet: the phone's settings decide, the app never overrides them.
 */
internal object CallRinger {
  private var player: MediaPlayer? = null
  private var vibrator: Vibrator? = null
  private var ringing: String? = null
  private val handler = Handler(Looper.getMainLooper())
  fun isRinging(id: String) = synchronized(this) { ringing == id }
  fun start(context: Context, id: String, expiresAt: Long) {
    val remaining = (expiresAt - System.currentTimeMillis()).coerceAtMost(RING)
    if (remaining <= 0 || notificationActive(context, id)) return
    val audio = context.getSystemService(AudioManager::class.java)
    val manager = context.getSystemService(NotificationManager::class.java)
    if (audio.ringerMode == AudioManager.RINGER_MODE_SILENT) return
    if (manager.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL) return
    synchronized(this) {
      if (ringing == id) return
      release()
      ringing = id
      vibrate(context)
      if (callMaySound(context)) {
        try {
          player = MediaPlayer().apply {
            setAudioAttributes(ringAttributes)
            setDataSource(context, ringtoneUri(context))
            isLooping = true
            prepare()
            start()
          }
        } catch (_: Exception) { player?.release(); player = null }
      }
      if (player == null && vibrator == null) { ringing = null; return }
      handler.postDelayed({ stop(id) }, remaining)
    }
  }
  private fun vibrate(context: Context) {
    val device = if (Build.VERSION.SDK_INT >= 31)
      context.getSystemService(VibratorManager::class.java)?.defaultVibrator
    else @Suppress("DEPRECATION") context.getSystemService(Vibrator::class.java)
    if (device == null || !device.hasVibrator()) return
    try {
      if (Build.VERSION.SDK_INT >= 26) device.vibrate(VibrationEffect.createWaveform(RING_VIBRATION, 0), ringAttributes)
      else @Suppress("DEPRECATION") device.vibrate(RING_VIBRATION, 0, ringAttributes)
      vibrator = device
    } catch (_: Exception) {}
  }
  fun stop(id: String?) = synchronized(this) { if (id == null || ringing == id) release() }
  private fun release() {
    handler.removeCallbacksAndMessages(null)
    try { player?.stop() } catch (_: IllegalStateException) {}
    player?.release(); player = null; ringing = null
    vibrator?.cancel(); vibrator = null
  }
}

/** Lets an answered call show over the lock screen; the app turns it off when the call ends. */
object YggdrasLockScreen {
  private val answer = Regex("^yggdras://calls/[a-f0-9-]{36}\\?action=answer$", RegexOption.IGNORE_CASE)
  fun apply(activity: Activity, intent: Intent?) {
    if (answer.matches(intent?.dataString ?: "")) set(activity, true)
  }
  fun set(activity: Activity, value: Boolean) {
    if (Build.VERSION.SDK_INT >= 27) { activity.setShowWhenLocked(value); activity.setTurnScreenOn(value) }
    else {
      @Suppress("DEPRECATION")
      val flags = android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
      if (value) activity.window.addFlags(flags) else activity.window.clearFlags(flags)
    }
  }
}

private fun missedStore(context: Context) =
  context.getSharedPreferences("yggdras-missed", Context.MODE_PRIVATE)

/** The number of calls missed since he last called back or answered. */
internal fun missedCount(context: Context): Int =
  missedStore(context).getStringSet("ids", emptySet())?.size ?: 0

internal fun missedTitle(count: Int): String =
  if (count <= 1) "You missed a call with Yggdras" else "$count missed calls with Yggdras"

internal fun recordMissed(context: Context, callId: String) {
  val ids = HashSet(missedStore(context).getStringSet("ids", emptySet()) ?: emptySet())
  if (!ids.add(callId)) return // the same missed call is never counted twice
  missedStore(context).edit().putStringSet("ids", ids).apply()
  showMissed(context)
}

internal fun showMissed(context: Context) {
  val count = missedCount(context)
  if (count == 0) return
  if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
  val manager = context.getSystemService(NotificationManager::class.java)
  if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(MISSED_CHANNEL) == null) {
    val channel = NotificationChannel(MISSED_CHANNEL, "Missed calls", NotificationManager.IMPORTANCE_DEFAULT)
    channel.description = "Calls from Yggdras you did not answer."
    channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    manager.createNotificationChannel(channel)
  }
  val back = Intent(Intent.ACTION_VIEW, Uri.parse("yggdras://calls/callback"), context, MainActivity::class.java)
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
  val callBack = PendingIntent.getActivity(context, MISSED_ID, back, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  val later = PendingIntent.getBroadcast(context, MISSED_ID + 1,
    Intent(context, YggdrasMissedReceiver::class.java).setAction(MISSED_LATER),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  val notification = NotificationCompat.Builder(context, MISSED_CHANNEL)
    .setSmallIcon(android.R.drawable.sym_call_missed).setContentTitle(missedTitle(count))
    .setContentText("Call back to go through it, or later.") // never what the call was about
    .setCategory(NotificationCompat.CATEGORY_MISSED_CALL).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
    .setContentIntent(callBack).setAutoCancel(true).setNumber(count)
    .addAction(0, "Call Back", callBack) // first action: the left button
    .addAction(0, "Later", later) // second action: the right button
    .build()
  manager.notify(MISSED_ID, notification)
}

/** He called back or answered a call: the missed count starts again from nothing. */
internal fun clearMissed(context: Context) {
  missedStore(context).edit().clear().apply()
  context.getSystemService(NotificationManager::class.java).cancel(MISSED_ID)
  context.getSystemService(AlarmManager::class.java).cancel(laterAlarm(context))
}

private fun laterAlarm(context: Context): PendingIntent = PendingIntent.getBroadcast(context, MISSED_ID + 2,
  Intent(context, YggdrasMissedReceiver::class.java).setAction(MISSED_AGAIN),
  PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

/** Later: hide the notification now and show it again in three hours (no ring). */
class YggdrasMissedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      MISSED_LATER -> {
        context.getSystemService(NotificationManager::class.java).cancel(MISSED_ID)
        context.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(
          AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + LATER_MS, laterAlarm(context))
      }
      MISSED_AGAIN -> showMissed(context)
    }
  }
}

class YggdrasMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    if (message.data["type"] == "yggdras_routine") {
      showRoutine(message)
      return
    }
    if (message.data["type"] != "yggdras_call") { super.onMessageReceived(message); return }
    val id = message.data["callId"] ?: return
    try { UUID.fromString(id) } catch (_: IllegalArgumentException) { return }
    val seen = getSharedPreferences("yggdras-call-delivery", MODE_PRIVATE)
    if (message.data["state"] != "ringing") {
      seen.edit().putLong("closed_"+id,System.currentTimeMillis()+120000).apply()
      stopRing(this, id)
      if (message.data["state"] == "missed") recordMissed(this, id)
      return
    }
    if (seen.getLong("closed_"+id,0)>System.currentTimeMillis()) return
    val expires = try { Instant.parse(message.data["expiresAt"]).toEpochMilli() } catch (_: Exception) { return }
    val remaining = (expires - System.currentTimeMillis()).coerceAtMost(RING)
    if (remaining <= 0) { stopRing(this, id); return }
    if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    if (seen.getLong(id, 0) >= expires) return
    // Bound the dedupe store: only the current unexpired invitation is necessary.
    val edit=seen.edit()
    for ((key,value) in seen.all) if (value is Long && value<System.currentTimeMillis()) edit.remove(key)
    edit.putLong(id,expires).apply()
    val manager = getSystemService(NotificationManager::class.java)
    ensureCallChannel(this)
    ensureQuietCallChannel(this)
    val sound = callMaySound(this)
    val display = Intent(this, YggdrasIncomingActivity::class.java).putExtra("callId", id).putExtra("expiresAt", expires)
    val full = PendingIntent.getActivity(this, id.hashCode(), display, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val person = Person.Builder().setName("Yggdras").setImportant(true).build()
    val notification = NotificationCompat.Builder(this, if (sound) CHANNEL else QUIET_CHANNEL)
      .setSmallIcon(android.R.drawable.sym_call_incoming).setContentTitle("Yggdras is calling")
      .setContentText("A scheduled check-in").setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setCategory(NotificationCompat.CATEGORY_CALL).setPriority(NotificationCompat.PRIORITY_MAX)
      .apply { if (sound) setSound(ringtoneUri(this@YggdrasMessagingService), AudioManager.STREAM_RING) } // Android 7 and older; the channel decides on 8+
      .setStyle(NotificationCompat.CallStyle.forIncomingCall(person, action(this,id,"decline"), action(this,id,"answer")))
      .setFullScreenIntent(full, true).setOngoing(true).setTimeoutAfter(remaining)
      .setSilent(CallRinger.isRinging(id)) // the open app is already playing the chime
      .build()
    // Insistent: the chime loops until answered, declined, expired or answered elsewhere.
    notification.flags = notification.flags or Notification.FLAG_INSISTENT
    manager.notify(notificationId(id), notification)
  }

  private fun showRoutine(message: RemoteMessage) {
    val id = message.data["deliveryId"] ?: return
    try { UUID.fromString(id) } catch (_: IllegalArgumentException) { return }
    val kind = message.data["kind"] ?: return
    if (kind.length > 40 || !kind.matches(Regex("[a-z_]+"))) return
    val expires = try { Instant.parse(message.data["expiresAt"]).toEpochMilli() } catch (_: Exception) { return }
    val remaining = (expires - System.currentTimeMillis()).coerceAtMost(240000L)
    if (remaining <= 0) return
    if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    val seen = getSharedPreferences("yggdras-routine-delivery", MODE_PRIVATE)
    if (seen.getLong(id, 0) >= expires) return
    val edit = seen.edit()
    for ((key, value) in seen.all) if (value is Long && value < System.currentTimeMillis()) edit.remove(key)
    edit.putLong(id, expires).apply()
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(ROUTINE_CHANNEL) == null) {
      val channel = NotificationChannel(ROUTINE_CHANNEL, "Daily reminders", NotificationManager.IMPORTANCE_DEFAULT)
      channel.description = "Quiet reminders for your daily routine."
      channel.lockscreenVisibility = Notification.VISIBILITY_PRIVATE
      manager.createNotificationChannel(channel)
    }
    fun destination(action: String): PendingIntent {
      val uri = Uri.parse("yggdras://routine/$id?action=$action")
      val intent = Intent(Intent.ACTION_VIEW, uri, this, MainActivity::class.java)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      return PendingIntent.getActivity(this, (id + action).hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    val title = when (kind) {
      "pre_task" -> "Time to start a task"
      "morning" -> "Your morning brief is ready"
      "evening" -> "Time for an evening review"
      "test" -> "Yggdras test reminder"
      else -> "A Yggdras reminder is ready"
    }
    val builder = NotificationCompat.Builder(this, ROUTINE_CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(title)
      .setContentText("Open Yggdras to see the details.")
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setContentIntent(destination("open"))
      .setAutoCancel(true)
      .setTimeoutAfter(remaining)
    if (kind == "pre_task") {
      builder.addAction(0, "Started", destination("started"))
      builder.addAction(0, "Not yet", destination("not_yet"))
    }
    manager.notify(notificationId(id), builder.build())
  }
}


/**
 * The call screen shown over the lock screen when the app is closed (Manoj, 2026-12-04: "the
 * interface is shitty"). A phone-call layout in the app's own colours (tokens.ts): who is
 * calling, then round Decline (left) and Answer (right) buttons with labels. The push never
 * carries the item's details, so the screen names no task or event.
 */
private fun incomingLayout(context: Context, onAction: (String) -> Unit): android.view.View {
  val density = context.resources.displayMetrics.density
  fun dp(value: Int) = (value * density).toInt()
  val bg = 0xff232b2d.toInt(); val text = 0xfff6f5ed.toInt(); val muted = 0xffcbd2cc.toInt()
  val accent = 0xffdce2cf.toInt(); val accentInk = 0xff29342c.toInt()
  val danger = 0xff602a28.toInt(); val success = 0xff1b4614.toInt()
  fun circle(color: Int) = android.graphics.drawable.GradientDrawable().apply {
    shape = android.graphics.drawable.GradientDrawable.OVAL; setColor(color)
  }
  val root = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    gravity = android.view.Gravity.CENTER_HORIZONTAL
    setBackgroundColor(bg)
    setPadding(dp(32), dp(96), dp(32), dp(72))
  }
  root.addView(TextView(context).apply {
    this.text = "Incoming call"; textSize = 16f; setTextColor(muted)
    gravity = android.view.Gravity.CENTER_HORIZONTAL
    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
  })
  root.addView(TextView(context).apply {
    this.text = "Y"; textSize = 40f; setTextColor(accentInk)
    gravity = android.view.Gravity.CENTER; background = circle(accent)
    layoutParams = LinearLayout.LayoutParams(dp(112), dp(112)).apply { topMargin = dp(40) }
  })
  root.addView(TextView(context).apply {
    this.text = "Yggdras"; textSize = 34f; setTextColor(text)
    typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL)
    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(24) }
  })
  root.addView(TextView(context).apply {
    this.text = "Scheduled check-in"; textSize = 17f; setTextColor(muted)
    layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) }
  })
  root.addView(android.view.View(context), LinearLayout.LayoutParams(1, 0, 1f)) // pushes the buttons down
  val row = LinearLayout(context).apply {
    orientation = LinearLayout.HORIZONTAL; gravity = android.view.Gravity.CENTER
  }
  for ((which, label, color, icon) in listOf(
    listOf("decline", "Decline", danger, android.R.drawable.ic_menu_close_clear_cancel),
    listOf("answer", "Answer", success, android.R.drawable.sym_action_call),
  )) {
    val column = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL; gravity = android.view.Gravity.CENTER_HORIZONTAL
      layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
    }
    column.addView(android.widget.ImageButton(context).apply {
      setImageResource(icon as Int); setColorFilter(text)
      background = circle(color as Int)
      contentDescription = label as String
      layoutParams = LinearLayout.LayoutParams(dp(76), dp(76))
      setOnClickListener { onAction(which as String) }
    })
    column.addView(TextView(context).apply {
      this.text = label as String; textSize = 15f; setTextColor(text)
      layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) }
    })
    row.addView(column)
  }
  root.addView(row)
  return root
}

class YggdrasIncomingActivity : Activity() {
  private var id = ""
  private val handler = Handler(Looper.getMainLooper())
  private val closed = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) { if (intent?.getStringExtra("callId") == id) finish() }
  }
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    id = intent.getStringExtra("callId") ?: run { finish(); return }
    val remaining = intent.getLongExtra("expiresAt",0) - System.currentTimeMillis()
    if (remaining <= 0) { finish(); return }
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true) }
    val filter = IntentFilter(CLOSED)
    if (Build.VERSION.SDK_INT >= 33) registerReceiver(closed,filter,Context.RECEIVER_NOT_EXPORTED) else registerReceiver(closed,filter)
    setContentView(incomingLayout(this) { which ->
      stopRing(this@YggdrasIncomingActivity, this@YggdrasIncomingActivity.id)
      action(this@YggdrasIncomingActivity, this@YggdrasIncomingActivity.id, which).send()
      finish()
    })
    handler.postDelayed({ finish() },remaining.coerceAtMost(RING))
  }
  override fun onDestroy() { handler.removeCallbacksAndMessages(null);try { unregisterReceiver(closed) } catch (_: IllegalArgumentException) {};super.onDestroy() }
}

class YggdrasAudioService : Service() {
  override fun onBind(intent: Intent?) = null
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val manager=getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT>=26) manager.createNotificationChannel(NotificationChannel("yggdras-audio","Call in progress",NotificationManager.IMPORTANCE_LOW))
    val notification=NotificationCompat.Builder(this,"yggdras-audio").setSmallIcon(android.R.drawable.sym_call_incoming)
      .setContentTitle("Call with Yggdras").setContentIntent(PendingIntent.getActivity(this,19421,packageManager.getLaunchIntentForPackage(packageName) ?: Intent(this,MainActivity::class.java),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)).setOngoing(true).setCategory(NotificationCompat.CATEGORY_CALL).build()
    startForeground(19421,notification)
    return START_NOT_STICKY
  }
}

class YggdrasCallsModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName()="YggdrasCalls"
  @ReactMethod fun startAudioService(promise: Promise) {
    try { ContextCompat.startForegroundService(context,Intent(context,YggdrasAudioService::class.java));promise.resolve(true) }
    catch (_: Exception) { promise.reject("audio_service","Android could not start the call audio service.") }
  }
  @ReactMethod fun stopAudioService() { context.stopService(Intent(context,YggdrasAudioService::class.java)) }
  @ReactMethod fun cancelCallNotification(id: String) { stopRing(context,id) }
  @ReactMethod fun ensureCallChannel() { ensureCallChannel(context) }
  @ReactMethod fun clearMissed() { clearMissed(context) }
  @ReactMethod fun ringInApp(id: String, expiresAt: Double) {
    try { UUID.fromString(id) } catch (_: IllegalArgumentException) { return }
    CallRinger.start(context, id, expiresAt.toLong())
  }
  @ReactMethod fun showOverLockScreen(value: Boolean) {
    val activity = reactApplicationContext.currentActivity ?: return
    activity.runOnUiThread { YggdrasLockScreen.set(activity, value) }
  }
  // Quick add (2026-12-04): Android's own date and time dialogs, resolved as "YYYY-MM-DD" /
  // "HH:mm", or null when dismissed. Plain platform dialogs: no extra native library.
  @ReactMethod fun pickDate(year: Int, month: Int, day: Int, promise: Promise) {
    val activity = reactApplicationContext.currentActivity ?: return promise.resolve(null)
    activity.runOnUiThread {
      var done = false
      val dialog = DatePickerDialog(activity, android.R.style.Theme_DeviceDefault_Dialog, { _, y, m, d ->
        done = true; promise.resolve(String.format("%04d-%02d-%02d", y, m + 1, d))
      }, year, month - 1, day)
      dialog.setOnDismissListener { if (!done) { done = true; promise.resolve(null) } }
      dialog.show()
    }
  }
  @ReactMethod fun pickTime(hour: Int, minute: Int, promise: Promise) {
    val activity = reactApplicationContext.currentActivity ?: return promise.resolve(null)
    activity.runOnUiThread {
      var done = false
      val dialog = TimePickerDialog(activity, android.R.style.Theme_DeviceDefault_Dialog, { _, h, m ->
        done = true; promise.resolve(String.format("%02d:%02d", h, m))
      }, hour, minute, true)
      dialog.setOnDismissListener { if (!done) { done = true; promise.resolve(null) } }
      dialog.show()
    }
  }
  @ReactMethod fun openFullScreenSettings() {
    if (Build.VERSION.SDK_INT>=34) context.startActivity(Intent("android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT",Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}
class YggdrasCallsPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(YggdrasCallsModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*,*>> = emptyList()
}
