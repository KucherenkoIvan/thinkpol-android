package org.thinkpol.android

import android.content.ContentProvider
import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.FileOutputStream

/** The installed apps' icons as pictures the window loads by address: `<app>?size=<pixels>`. */
class Icons : ContentProvider() {
    override fun onCreate() = true

    override fun getType(uri: Uri) = "image/png"

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val size = uri.getQueryParameter("size")!!.toInt()
        val picture = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val icon = context!!.packageManager.getApplicationIcon(uri.lastPathSegment!!)
        icon.setBounds(0, 0, size, size)
        icon.draw(Canvas(picture))
        return openPipeHelper(uri, "image/png", null, picture) { pipe, _, _, _, p ->
            p!!.compress(Bitmap.CompressFormat.PNG, 0, FileOutputStream(pipe.fileDescriptor))
        }
    }

    override fun query(uri: Uri, columns: Array<String>?, where: String?, args: Array<String>?, order: String?) = null
    override fun insert(uri: Uri, values: ContentValues?) = null
    override fun update(uri: Uri, values: ContentValues?, where: String?, args: Array<String>?) = 0
    override fun delete(uri: Uri, where: String?, args: Array<String>?) = 0
}
