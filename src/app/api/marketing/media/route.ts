import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createSupabaseServiceClient } from '@/lib/supabase/server';
import { validateAdminMediaUpload } from '@/lib/storage/admin-upload-policy';

export const runtime = 'nodejs';
const extensions: Record<string,string> = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'};
function authorized(request: Request) {
  const secret = process.env.MARKETING_MEDIA_TOKEN;
  const supplied = request.headers.get('authorization') || '';
  if (!secret || secret.length < 32) return false;
  const hash = (s:string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(hash(supplied), hash('Bearer ' + secret));
}
export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({error:'No autorizado'}, {status:401});
  const length = Number(request.headers.get('content-length'));
  if (!Number.isSafeInteger(length) || length <= 0 || length > 4 * 1024 * 1024) return NextResponse.json({error:'Tamaño no válido; máximo 4 MiB por solicitud'}, {status:413});
  const form = await request.formData().catch(() => null);
  const files = form?.getAll('files') || [];
  if (!files.length || files.length > 10 || files.some(f => !(f instanceof File))) return NextResponse.json({error:'Envía entre 1 y 10 imágenes'}, {status:400});
  const images = files as File[];
  for (const file of images) {
    const valid = validateAdminMediaUpload({fileName:file.name,contentType:file.type,size:file.size});
    if (!valid.ok || !extensions[file.type]) return NextResponse.json({error:'Imagen no válida'}, {status:400});
    const b = new Uint8Array(await file.slice(0,16).arrayBuffer());
    const ascii = (start:number,end:number) => String.fromCharCode(...b.slice(start,end));
    const ok = file.type === 'image/jpeg' ? b[0]===255 && b[1]===216 && b[2]===255 : file.type === 'image/png' ? [137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v) : file.type === 'image/gif' ? ['GIF87a','GIF89a'].includes(ascii(0,6)) : ascii(0,4)==='RIFF' && ascii(8,12)==='WEBP';
    if (!ok) return NextResponse.json({error:'Formato de imagen no válido'}, {status:400});
  }
  const storage = createSupabaseServiceClient().storage.from('productos');
  const items = [];
  for (const file of images) {
    const path = 'ads-media/'+new Date().toISOString().slice(0,10)+'/'+randomUUID()+'.'+extensions[file.type];
    const {error} = await storage.upload(path,file,{contentType:file.type,upsert:false});
    items.push(error ? {name:file.name,error:'No se pudo subir'} : {name:file.name,path,publicUrl:storage.getPublicUrl(path).data.publicUrl});
  }
  return NextResponse.json({items},{status:items.some(i=>'error' in i)?207:201});
}
