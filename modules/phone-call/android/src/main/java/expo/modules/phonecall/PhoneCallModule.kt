package expo.modules.phonecall

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * সাপ্লায়ার tab: call a number now (ACTION_CALL, needs CALL_PHONE granted) or open the dialer
 * with it filled in (ACTION_DIAL, no permission; the user taps the green button).
 */
class PhoneCallModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PhoneCall")

    Function("canCall") {
      ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
    }

    /** true = the call was placed; false = no permission (the JS side opens the dialer). */
    Function("call") { number: String ->
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE) != PackageManager.PERMISSION_GRANTED) {
        return@Function false
      }
      val intent = Intent(Intent.ACTION_CALL, Uri.fromParts("tel", number, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      true
    }

    /**
     * বাকির মেসেজ: WhatsApp's share screen straight into this number's chat (jid) with the text
     * typed in. Started from our activity (no new task), so after Send WhatsApp closes and our app
     * is back. WhatsApp first, then WhatsApp Business. false = neither installed.
     */
    Function("whatsapp") { number: String, text: String ->
      val activity = appContext.currentActivity
      for (pkg in listOf("com.whatsapp", "com.whatsapp.w4b")) {
        val intent = Intent(Intent.ACTION_SEND)
          .setType("text/plain")
          .putExtra(Intent.EXTRA_TEXT, text)
          .putExtra("jid", "$number@s.whatsapp.net")
          .setPackage(pkg)
        try {
          if (activity != null) activity.startActivity(intent)
          else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
          return@Function true
        } catch (_: ActivityNotFoundException) {
          // not installed: try the next one
        }
      }
      false
    }
  }
}
