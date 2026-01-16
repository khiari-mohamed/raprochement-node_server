import { Module } from '@nestjs/common';
import { RegularizationService } from './regularization.service';
import { PCNService } from './pcn.service';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [RegularizationService, PCNService],
  exports: [RegularizationService, PCNService],
})
export class RegularizationModule {}
