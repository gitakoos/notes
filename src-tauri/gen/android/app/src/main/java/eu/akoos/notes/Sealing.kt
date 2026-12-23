package eu.akoos.notes

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val KEY_STORE = "AndroidKeyStore"
private const val KEY_NAME = "notes"
private const val KEY_BITS = 256
private const val CIPHER = "AES/GCM/NoPadding"
private const val IV_BYTES = 12
private const val TAG_BITS = 128

/** Encrypts with a key that never leaves the phone's key store. */
object Sealing {
  private fun key(): SecretKey? = KeyStore.getInstance(KEY_STORE).apply { load(null) }.getKey(KEY_NAME, null) as SecretKey?

  /** Makes a new key; what the one before sealed cannot be opened any more. */
  fun renew() {
    val maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEY_STORE)
    maker.init(
      KeyGenParameterSpec.Builder(KEY_NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(KEY_BITS)
        .build(),
    )
    maker.generateKey()
  }

  fun seal(bytes: ByteArray): ByteArray =
    Cipher.getInstance(CIPHER).run {
      init(Cipher.ENCRYPT_MODE, checkNotNull(key()) { "the key store has no key" })
      iv + doFinal(bytes)
    }

  /** The bytes that were sealed, or null when the key store has lost the key, or has another one by now. */
  fun open(sealed: ByteArray): ByteArray? {
    val key = key() ?: return null
    return Cipher.getInstance(CIPHER).run {
      init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES))
      try {
        doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
      } catch (_: AEADBadTagException) {
        null
      }
    }
  }
}
