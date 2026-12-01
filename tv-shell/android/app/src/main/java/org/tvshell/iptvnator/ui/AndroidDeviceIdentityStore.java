package org.tvshell.iptvnator.ui;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import org.json.JSONObject;
import org.tvshell.iptvnator.ShellApp;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Provides persistent OS hardware identity (Settings.Secure.ANDROID_ID) and
 * AndroidKeyStore AES-GCM protected credential storage for Yestream.
 */
final class AndroidDeviceIdentityStore {

    private static final String PREFS_NAME = "yestream_device_secure";
    private static final String KEYSTORE_ALIAS = "yestream_device_credential_aes";
    private static final String KEY_ENC_CREDENTIAL = "enc_credential";
    private static final String KEY_CREDENTIAL_IV = "enc_credential_iv";
    private static final String KEY_FALLBACK_CREDENTIAL = "credential_fallback";
    private static final String KEY_MAC = "mac";
    private static final String KEY_KEY6 = "key6";

    private AndroidDeviceIdentityStore() {}

    static String readAndroidId(Context context) {
        try {
            return Settings.Secure.getString(
                context.getContentResolver(),
                Settings.Secure.ANDROID_ID
            );
        } catch (RuntimeException e) {
            Log.w(ShellApp.TAG, "Failed to read ANDROID_ID", e);
            return null;
        }
    }

    static JSONObject loadCredential(Context context) {
        JSONObject out = new JSONObject();
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String mac = prefs.getString(KEY_MAC, null);
        String key6 = prefs.getString(KEY_KEY6, null);
        String credential = decryptCredential(prefs);
        boolean encrypted = prefs.contains(KEY_ENC_CREDENTIAL);
        try {
            out.put("credential", credential != null ? credential : JSONObject.NULL);
            out.put("mac", mac != null ? mac : JSONObject.NULL);
            out.put("key6", key6 != null ? key6 : JSONObject.NULL);
            out.put("encrypted", encrypted);
        } catch (Exception ignored) {
        }
        return out;
    }

    static JSONObject saveCredential(Context context, String payloadJson) {
        JSONObject out = new JSONObject();
        try {
            JSONObject input = payloadJson != null && !payloadJson.isEmpty()
                ? new JSONObject(payloadJson)
                : new JSONObject();

            SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit();

            if (input.has("mac")) {
                String mac = input.isNull("mac") ? null : input.optString("mac", null);
                if (mac != null && !mac.isEmpty()) editor.putString(KEY_MAC, mac);
                else editor.remove(KEY_MAC);
            }
            if (input.has("key6")) {
                String key6 = input.isNull("key6") ? null : input.optString("key6", null);
                if (key6 != null && !key6.isEmpty()) editor.putString(KEY_KEY6, key6);
                else editor.remove(KEY_KEY6);
            }
            if (input.has("credential")) {
                String cred = input.isNull("credential") ? null : input.optString("credential", null);
                if (cred != null && !cred.isEmpty()) {
                    writeEncryptedCredential(editor, cred);
                } else {
                    editor.remove(KEY_ENC_CREDENTIAL);
                    editor.remove(KEY_CREDENTIAL_IV);
                    editor.remove(KEY_FALLBACK_CREDENTIAL);
                }
            }
            editor.apply();
            out.put("ok", true);
        } catch (Exception e) {
            Log.w(ShellApp.TAG, "Failed to save device credential", e);
            try {
                out.put("ok", false);
            } catch (Exception ignored) {
            }
        }
        return out;
    }

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEYSTORE_ALIAS)) {
            KeyStore.Entry entry = ks.getEntry(KEYSTORE_ALIAS, null);
            if (entry instanceof KeyStore.SecretKeyEntry) {
                return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
            }
        }
        KeyGenerator generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            "AndroidKeyStore"
        );
        generator.init(
            new KeyGenParameterSpec.Builder(
                KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return generator.generateKey();
    }

    private static void writeEncryptedCredential(SharedPreferences.Editor editor, String credential) {
        try {
            SecretKey key = getOrCreateKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] cipherBytes = cipher.doFinal(credential.getBytes(StandardCharsets.UTF_8));
            byte[] iv = cipher.getIV();
            editor.putString(KEY_ENC_CREDENTIAL, Base64.encodeToString(cipherBytes, Base64.NO_WRAP));
            editor.putString(KEY_CREDENTIAL_IV, Base64.encodeToString(iv, Base64.NO_WRAP));
            editor.remove(KEY_FALLBACK_CREDENTIAL);
        } catch (Exception e) {
            Log.w(ShellApp.TAG, "Keystore encryption unavailable; storing in private SharedPreferences", e);
            editor.remove(KEY_ENC_CREDENTIAL);
            editor.remove(KEY_CREDENTIAL_IV);
            editor.putString(KEY_FALLBACK_CREDENTIAL, credential);
        }
    }

    private static String decryptCredential(SharedPreferences prefs) {
        String enc = prefs.getString(KEY_ENC_CREDENTIAL, null);
        String ivStr = prefs.getString(KEY_CREDENTIAL_IV, null);
        if (enc != null && ivStr != null) {
            try {
                KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
                ks.load(null);
                SecretKey key = (SecretKey) ks.getKey(KEYSTORE_ALIAS, null);
                if (key == null) return null;
                byte[] cipherBytes = Base64.decode(enc, Base64.NO_WRAP);
                byte[] iv = Base64.decode(ivStr, Base64.NO_WRAP);
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
                byte[] plain = cipher.doFinal(cipherBytes);
                return new String(plain, StandardCharsets.UTF_8);
            } catch (Exception e) {
                Log.w(ShellApp.TAG, "Failed to decrypt Android credential", e);
                return null;
            }
        }
        return prefs.getString(KEY_FALLBACK_CREDENTIAL, null);
    }
}
