package eu.akoos.notes

import android.content.Context
import java.io.File
import java.security.SecureRandom

private const val KEY_BYTES = 32
/** Where `phone.rs` lets the CLI keep its session. */
private const val CLI_FOLDER = "session"

/** The two keys of this installation, for the encrypted copy and for the session of the CLI. They lie sealed on the phone. */
object PhoneKeys {
  class Hex(val store: String, val cli: String)

  private fun file(context: Context) = File(context.noBackupFilesDir, "keys.bin")

  private fun kept(context: Context): ByteArray? = file(context).run { if (exists()) Sealing.open(readBytes()) else null }

  private fun hexOf(bytes: ByteArray): Hex {
    val hex = { from: Int -> bytes.copyOfRange(from, from + KEY_BYTES).joinToString("") { "%02x".format(it) } }
    return Hex(hex(0), hex(KEY_BYTES))
  }

  /** The keys, if there are any yet. */
  fun known(context: Context): Hex? = kept(context)?.let(::hexOf)

  @Synchronized
  fun get(context: Context): Hex = known(context) ?: hexOf(make(context))

  private fun make(context: Context): ByteArray {
    // (a session of the CLI encrypted with lost keys would only fail at every call)
    File(context.filesDir, CLI_FOLDER).deleteRecursively()
    Sealing.renew()
    val bytes = ByteArray(2 * KEY_BYTES).also { SecureRandom().nextBytes(it) }
    val fresh = File(file(context).path + ".new")
    fresh.outputStream().use {
      it.write(Sealing.seal(bytes))
      it.fd.sync()
    }
    check(fresh.renameTo(file(context))) { "the keys could not be kept" }
    return bytes
  }
}
