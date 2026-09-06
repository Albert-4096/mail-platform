export interface EncodedAttachment {
  filename: string;
  contentType: string;
  content: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // readAsDataURL yields "data:<mime>;base64,<payload>" — only the part
      // after the comma is the base64 payload sendMessage expects.
      const result = reader.result as string;
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("file_read_failed"));
    reader.readAsDataURL(file);
  });
}

export async function encodeAttachment(file: File): Promise<EncodedAttachment> {
  return {
    filename: file.name,
    contentType: file.type,
    content: await fileToBase64(file),
  };
}
