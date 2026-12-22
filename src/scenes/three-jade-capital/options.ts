import type { ParamRecord } from '@engine/core/inspector';

export interface Options extends ParamRecord {
  cloudHeight: number;
  wind: number;
  nebula: number;
  translucency: number;
  exposure: number;
  spirit: boolean;
  sequence: boolean;
}

export const startOptions: Options = {
  cloudHeight: 0,
  wind: 1,
  nebula: 1,
  translucency: 0.6,
  exposure: 0.06,
  spirit: true,
  sequence: false,
};
