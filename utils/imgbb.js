/**
 * Uploads an in-memory image buffer to ImgBB. The API key stays server-side
 * (IMGBB_API_KEY) and is never sent to the browser.
 */
export async function uploadToImgbb(buffer, name = "pizzahub-image") {
  const apiKey = process.env.IMGBB_API_KEY;
  if (!apiKey) throw new Error("Image hosting is not configured (missing IMGBB_API_KEY)");

  const form = new FormData();
  form.append("image", new Blob([buffer]), name);

  const response = await fetch(`https://api.imgbb.com/1/upload?key=${apiKey}`, {
    method: "POST",
    body: form,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.data?.url) {
    throw new Error(data?.error?.message || "ImgBB upload failed");
  }
  return data.data.url;
}
