import { put } from '@vercel/blob';
import { readFileSync } from 'fs';

async function uploadIcon() {
  const iconBuffer = readFileSync('public/bushido-toad-app-icon.png');
  
  // Upload with explicit content type
  const blob = await put('bushido-toad-app-icon.png', iconBuffer, {
    access: 'public',
    contentType: 'image/png',
  });
  
  console.log('Icon uploaded to Vercel Blob:');
  console.log('URL:', blob.url);
  console.log('Use this URL for iconUrl in farcaster.json');
}

uploadIcon().catch(console.error);
