import { NextResponse } from 'next/server';

export async function PUT(req: Request) {
  const { searchParams } = new URL(req.url);
  const key = searchParams.get('key') || 'proof-photo.jpg';
  const buf = await req.arrayBuffer();
  return NextResponse.json({
    ok: true,
    mockS3Stored: true,
    key,
    bytesReceived: buf.byteLength,
  });
}
