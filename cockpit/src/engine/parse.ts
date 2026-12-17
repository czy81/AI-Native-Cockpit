// 让大模型把上传的文件整理成一行一件货品：网页（在线版）和本机后台共用同一份提示词。
// 这个文件也会被 Node 直接运行，所以只用 import type、相对路径带 .ts 后缀。
import type { LlmCall } from './types.ts';
import type { ImportMode } from './stock.ts';

export type Purpose = ImportMode | 'sales';
export const MAX_ROWS = 1000;
export const PURPOSES: Purpose[] = ['list', 'in', 'count', 'sales'];

const nn = { type: ['number', 'null'] };
export function aiCall(text: string, purpose: Purpose): LlmCall {
  const what = purpose === 'sales' ? '一天的销售单：每件货品卖了几件（qty）、金额（amt，元）。如果有整单合计、成交单数、进店人数，填进 totals'
    : purpose === 'in' ? '进货单：每件货品进了几件（qty）、单价（price，元）'
      : purpose === 'count' ? '盘点表：每件货品实际有几件（stock）、单价（price，元）'
        : '货品清单 / 库存表：每件货品的名称、库存（stock，件）、单价（price，元）、库存提醒线（low，件，没有就 null）';
  const row = { type: 'object', additionalProperties: false, required: ['name', 'qty', 'amt', 'stock', 'price', 'low'], properties: { name: { type: 'string' }, qty: nn, amt: nn, stock: nn, price: nn, low: nn } };
  return {
    task: 'parse', effort: 'low', ctx: {},
    prompt: `下面是一家店上传的文件内容，是${what}。\n把它整理成一行一件货品。规则：\n- name 用货品名称（没有名称就用货号），不要改写名称\n- 没有的数填 null，不要编\n- 跳过合计、表头、备注这类不是货品的行\n- 最多 ${MAX_ROWS} 行\n\n文件内容：\n"""\n${text.slice(0, 40000)}\n"""`,
    schema: { type: 'object', additionalProperties: false, required: ['rows', 'totals'], properties: {
      rows: { type: 'array', items: row },
      totals: { type: 'object', additionalProperties: false, required: ['sales', 'orders', 'visits'], properties: { sales: nn, orders: nn, visits: nn } },
    } },
  };
}
