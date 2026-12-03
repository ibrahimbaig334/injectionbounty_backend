import 'express-serve-static-core';
import { Network } from '../constants/app.constants';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
    network?: Network;
  }
}
