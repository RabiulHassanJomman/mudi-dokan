package expo.modules.appupdate

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Remote app update (docs/PLAN.md › Remote app update):
 * - versionCode: what is installed
 * - copySelf: this phone's installed APK → a file (the admin uploads it to Drive)
 * - apkInfo: package, versionCode and signing key of a downloaded APK, checked before install
 * - canInstall / openInstallSettings: Android's "install unknown apps" for this app
 * - install: opens Android's install screen (the user taps Install; data stays)
 */
class AppUpdateModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AppUpdate")

    Function("versionCode") {
      versionCodeOf(context.packageManager.getPackageInfo(context.packageName, 0))
    }

    AsyncFunction("copySelf") { output: String ->
      val ai = context.applicationInfo
      if (!ai.splitSourceDirs.isNullOrEmpty()) throw IllegalStateException("installed as split APKs: cannot send")
      val src = File(ai.sourceDir)
      val dst = File(toPath(output))
      dst.parentFile?.mkdirs()
      src.inputStream().use { i -> dst.outputStream().use { o -> i.copyTo(o, 1 shl 16) } }
      mapOf("bytes" to dst.length().toDouble())
    }

    AsyncFunction("apkInfo") { path: String ->
      val f = File(toPath(path))
      if (!f.exists()) return@AsyncFunction null
      val pm = context.packageManager
      val archive = archiveInfo(pm, f.path) ?: return@AsyncFunction null
      val mine = signers(pm.getPackageInfo(context.packageName, signFlag()))
      val theirs = signers(archive)
      mapOf(
        "packageName" to archive.packageName,
        "versionCode" to versionCodeOf(archive),
        // signatures unreadable → let Android's installer decide (it refuses another key itself)
        "sameSigner" to (theirs.isEmpty() || mine.isEmpty() || theirs == mine),
      )
    }

    Function("canInstall") {
      Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()
    }

    Function("openInstallSettings") {
      val i = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
      } else {
        Intent(Settings.ACTION_SECURITY_SETTINGS)
      }
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(i)
    }

    AsyncFunction("install") { path: String ->
      val f = File(toPath(path))
      if (!f.exists()) throw IllegalStateException("no file")
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.appupdate", f)
      val i = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(i)
    }
  }

  private fun toPath(p: String): String = if (p.startsWith("file:")) Uri.parse(p).path ?: p else p

  private fun versionCodeOf(p: PackageInfo): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) p.longVersionCode.toInt() else @Suppress("DEPRECATION") p.versionCode

  @Suppress("DEPRECATION")
  private fun signFlag(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES

  private fun archiveInfo(pm: PackageManager, path: String): PackageInfo? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageArchiveInfo(path, PackageManager.PackageInfoFlags.of(signFlag().toLong()))
    } else {
      @Suppress("DEPRECATION") pm.getPackageArchiveInfo(path, signFlag())
    }

  @Suppress("DEPRECATION")
  private fun signers(p: PackageInfo): Set<String> {
    val sigs = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      p.signingInfo?.let { if (it.hasMultipleSigners()) it.apkContentsSigners else it.signingCertificateHistory }
    } else {
      p.signatures
    }
    return sigs?.map { it.toCharsString() }?.toSet() ?: emptySet()
  }
}
