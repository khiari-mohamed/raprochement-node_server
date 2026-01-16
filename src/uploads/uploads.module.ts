import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { BullModule } from '@nestjs/bull';
import { UploadController } from './uploads.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [
    HttpModule, 
    PrismaModule,
    BullModule.registerQueue({ name: 'file-processing' }),
  ],
  controllers: [UploadController],
  providers: [],
  exports: [],
})
export class UploadsModule {}
