package dev.omni.beacon

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val KEYSTORE = "AndroidKeyStore"

/** The Keystore key that encrypts every value; it never leaves the Keystore */
private const val KEY_ALIAS = "beacon-secure-storage"

/** The preferences file holding the encrypted values */
private const val PREFS = "secure_storage"

private const val TRANSFORMATION = "AES/GCM/NoPadding"
private const val IV_BYTES = 12
private const val TAG_BITS = 128

/**
 * Secrets encrypted with a key the Android Keystore holds, so a copy of the
 * app's files alone reveals nothing. Errors never carry a value
 */
class SecureStore(context: Context) {
  private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /**
   * The value under [name], or null when there is none. One this phone's key
   * cannot open (restored from another phone's backup) is dropped, since
   * nothing ever will
   */
  fun get(name: String): String? {
    val stored = prefs.getString(name, null) ?: return null
    val key = existingKey()
    if (key != null) {
      try {
        val bytes = Base64.decode(stored, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, bytes, 0, IV_BYTES))
        cipher.updateAAD(name.toByteArray())
        return String(cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES))
      } catch (_: AEADBadTagException) {
      } catch (_: KeyPermanentlyInvalidatedException) {
      }
    }
    delete(name)
    return null
  }

  /** Store [value] under [name], replacing any value there */
  fun set(name: String, value: String) {
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, existingKey() ?: createKey())
    // Ties the value to its name, so one cannot be swapped for another
    cipher.updateAAD(name.toByteArray())
    val bytes = cipher.iv + cipher.doFinal(value.toByteArray())
    val saved = prefs.edit().putString(name, Base64.encodeToString(bytes, Base64.NO_WRAP)).commit()
    check(saved) { "could not write secure storage" }
  }

  /** Remove the value under [name]; removing one that is absent succeeds */
  fun delete(name: String) {
    check(prefs.edit().remove(name).commit()) { "could not write secure storage" }
  }

  private fun existingKey(): SecretKey? =
    KeyStore.getInstance(KEYSTORE).apply { load(null) }.getKey(KEY_ALIAS, null) as? SecretKey

  private fun createKey(): SecretKey =
    KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
      init(
        KeyGenParameterSpec.Builder(
          KEY_ALIAS,
          KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256)
          .build(),
      )
      generateKey()
    }
}
