/**
 * Loads the bundled real photographic sample pair (clean reference + realistically tampered twin).
 * Tampering includes: copy-move cloned peak, blurred inpainting patch on the road,
 * double JPEG compression mismatch (Q68 -> Q96), and a fresh text timestamp overlay.
 */

async function fetchFile(url, name) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load ${url}`);
  const blob = await res.blob();
  return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

export async function generateSamplePair() {
  const [primaryFile, refFile] = await Promise.all([
    fetchFile('./sample_tampered.jpg', 'highlands_tampered.jpg'),
    fetchFile('./sample_clean.jpg', 'highlands_original.jpg'),
  ]);
  return { primaryFile, refFile };
}
