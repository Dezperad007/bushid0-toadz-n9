import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'fs';

// Read the existing icon and flatten it (remove alpha channel) 
// Base requires: 1024x1024px PNG, no alpha
async function fixIcon() {
  try {
    const input = readFileSync('public/bushido-toad-cherry-icon.png');
    
    const output = await sharp(input)
      .flatten({ background: { r: 135, g: 206, b: 235 } }) // sky blue background to fill any alpha
      .resize(1024, 1024, { fit: 'cover' })
      .png({ quality: 100 })
      .toBuffer();
    
    writeFileSync('public/bushido-toad-app-icon.png', output);
    
    // Also check the metadata
    const metadata = await sharp(input).metadata();
    console.log('Original icon metadata:', {
      width: metadata.width,
      height: metadata.height,
      format: metadata.format,
      hasAlpha: metadata.hasAlpha,
      channels: metadata.channels,
    });
    
    const newMeta = await sharp(output).metadata();
    console.log('Fixed icon metadata:', {
      width: newMeta.width,
      height: newMeta.height,
      format: newMeta.format,
      hasAlpha: newMeta.hasAlpha,
      channels: newMeta.channels,
    });
    
    console.log('Icon saved to public/bushido-toad-app-icon.png');
  } catch (err) {
    console.error('Error:', err);
  }
}

fixIcon();
