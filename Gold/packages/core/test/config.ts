/** ملفات الإعداد الحقيقية للتطبيق: الاختبارات تعمل على القيم نفسها التي يستخدمها الخادم. */
import model from '../../../config/model.json' with { type: 'json' };
import app from '../../../config/app.json' with { type: 'json' };
import sectors from '../../../config/sectors.json' with { type: 'json' };
import events from '../../../config/events.json' with { type: 'json' };
import portfolio from '../../../config/portfolio.json' with { type: 'json' };
import type { ForecastParams, DriverParams, StockParams, SectorProfile, LevelParams } from '../src';

export const forecastParams = model.forecast as ForecastParams;
export const driverParams = model.drivers as unknown as DriverParams;
export const stockParams = model.stocks as StockParams;
const { $comment: _c, ...profiles } = sectors;
export const sectorProfiles = profiles as unknown as Record<string, SectorProfile>;
export const levelParams = app.levels as { gold: LevelParams; silver: LevelParams };
export { model, app, events, portfolio };
