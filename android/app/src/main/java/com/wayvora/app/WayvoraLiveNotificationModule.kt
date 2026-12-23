package com.wayvora.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.widget.RemoteViews
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import kotlin.math.max

/**
 * Updates expo-location's existing foreground ride-tracking notification in place
 * with a Black & Warm Silver RemoteViews live dashboard and native Chronometer.
 *
 * Reuses the exact notification ID and channel created by LocationTaskService
 * so Android never displays duplicate notifications.
 */
class WayvoraLiveNotificationModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  private var lastNotificationId: Int = DEFAULT_LOCATION_NOTIFICATION_ID

  override fun getName(): String = "WayvoraLiveNotification"

  private fun getChannelId(): String =
    "${reactContext.packageName}:WAYVORA_RIDE_LOCATION_TASK"

  private fun getNotificationManager(): NotificationManager? =
    reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager

  private fun resolveActiveNotificationId(
    manager: NotificationManager,
    channelId: String
  ): Int {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      val matching = manager.activeNotifications.firstOrNull { sbn ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          sbn.notification.channelId == channelId
        } else {
          sbn.id >= DEFAULT_LOCATION_NOTIFICATION_ID
        }
      }
      if (matching != null) {
        lastNotificationId = matching.id
        return matching.id
      }
    }
    return lastNotificationId
  }

  private fun ensureChannel(manager: NotificationManager, channelId: String) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      if (manager.getNotificationChannel(channelId) == null) {
        val channel = NotificationChannel(
          channelId,
          "Wayvora Ride Tracking",
          NotificationManager.IMPORTANCE_LOW
        ).apply {
          description = "Ongoing live ride dashboard notification"
          setShowBadge(false)
          enableVibration(false)
          enableLights(false)
          lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(channel)
      }
    }
  }

  private fun buildContentIntent(): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("wayvora://")).apply {
      setPackage(reactContext.packageName)
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    } else {
      PendingIntent.FLAG_UPDATE_CURRENT
    }
    return PendingIntent.getActivity(reactContext, 1001, intent, flags)
  }

  @ReactMethod
  fun updateLiveNotification(payload: ReadableMap) {
    val manager = getNotificationManager() ?: return
    val channelId = getChannelId()
    ensureChannel(manager, channelId)

    val notificationId = resolveActiveNotificationId(manager, channelId)

    val avgSpeedText = payload.getString("avgSpeedText") ?: "-- km/h"
    val topSpeedText = payload.getString("topSpeedText") ?: "-- km/h"
    val currentArea = payload.getString("currentArea") ?: "Locating..."
    val startedAtMs = if (payload.hasKey("startedAtMs")) {
      payload.getDouble("startedAtMs").toLong()
    } else {
      System.currentTimeMillis()
    }

    // Native Chronometer ticks every second in SystemUI even while screen is locked.
    val elapsedMs = max(0L, System.currentTimeMillis() - startedAtMs)
    val chronometerBase = SystemClock.elapsedRealtime() - elapsedMs

    val pkg = reactContext.packageName

    val collapsedView = RemoteViews(pkg, R.layout.notification_live_ride_collapsed).apply {
      setTextViewText(R.id.live_avg_speed_collapsed, avgSpeedText)
      setTextViewText(R.id.live_top_speed_collapsed, topSpeedText)
      setChronometer(R.id.live_duration_collapsed, chronometerBase, null, true)
    }

    val expandedView = RemoteViews(pkg, R.layout.notification_live_ride_expanded).apply {
      setTextViewText(R.id.live_avg_speed_expanded, avgSpeedText)
      setTextViewText(R.id.live_top_speed_expanded, topSpeedText)
      setChronometer(R.id.live_duration_expanded, chronometerBase, null, true)
      setTextViewText(R.id.live_location_expanded, currentArea)
    }

    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(reactContext, channelId)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(reactContext)
    }

    val iconResId = reactContext.resources
      .getIdentifier("notification_icon", "drawable", pkg)
      .takeIf { it != 0 } ?: reactContext.applicationInfo.icon

    builder
      .setSmallIcon(iconResId)
      .setContentTitle("WAYVORA · LIVE RIDE")
      .setContentText("Avg $avgSpeedText · Top $topSpeedText · $currentArea")
      .setContentIntent(buildContentIntent())
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(true)
      .setShowWhen(false)
      .setColor(Color.parseColor("#1C1B1A"))
      .setColorized(true)
      .setCategory(Notification.CATEGORY_NAVIGATION)
      .setVisibility(Notification.VISIBILITY_PUBLIC)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      builder
        .setCustomContentView(collapsedView)
        .setCustomBigContentView(expandedView)
    }

    try {
      manager.notify(notificationId, builder.build())
    } catch (_: SecurityException) {
      // Notification permission revoked — keep GPS ride tracking alive silently.
    }
  }

  @ReactMethod
  fun clearLiveNotification() {
    val manager = getNotificationManager() ?: return
    val channelId = getChannelId()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      manager.activeNotifications
        .filter { sbn ->
          Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            sbn.notification.channelId == channelId
        }
        .forEach { manager.cancel(it.id) }
    }
    manager.cancel(lastNotificationId)
    lastNotificationId = DEFAULT_LOCATION_NOTIFICATION_ID
  }

  companion object {
    private const val DEFAULT_LOCATION_NOTIFICATION_ID = 481756
  }
}
