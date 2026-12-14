import { handleUpload } from '@vercel/blob/client';
export default async function handler(req, res) {
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const json = await handleUpload({
      body, request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        if (clientPayload !== process.env.PANTALLA_PIN) throw new Error('PIN incorrecto');
        return { allowedContentTypes: ['video/*', 'image/*'], addRandomSuffix: true, maximumSizeInBytes: 2 * 1024 ** 3 };
      },
      onUploadCompleted: async () => {},
    });
    res.status(200).json(json);
  } catch (e) { res.status(400).json({ error: e.message }); }
}
