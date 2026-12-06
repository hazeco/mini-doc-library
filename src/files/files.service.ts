import fs from 'node:fs';
import { Injectable, NotFoundException, StreamableFile } from '@nestjs/common';

@Injectable()
export class FilesService {
  getStreamableFile(filePath: string, fileName: string): StreamableFile {
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('Stored file not found on disk');
    }

    const safeFileName = fileName.replace(/["\\\r\n]/g, '_');
    const stream = fs.createReadStream(filePath);
    return new StreamableFile(stream, {
      disposition: `attachment; filename="${safeFileName}"`,
    });
  }

  safeUnlink(filePath?: string): void {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // Ignore cleanup errors when removing orphaned uploads.
    }
  }
}
