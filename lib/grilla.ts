import type { sheets_v4 } from 'googleapis';

// Las pestañas de Google Sheets traen un tope de filas (1.000 al crearlas): escribir más abajo da el error
// "exceeds grid limits". El 18-dic-2026 «Ventas Caja» llegó a 1.000 y la caja dejó de guardar ventas (quedaron
// guardadas en las PCs como «sin subir»). Esto escribe normal y, solo si choca con el tope, agrega filas y reintenta.
export async function conLugar<T>(s: sheets_v4.Sheets, id: string, hoja: string, fila: number, escribir: () => Promise<T>): Promise<T> {
  try {
    return await escribir();
  } catch (e) {
    if (!/grid limits/i.test(String((e as Error)?.message ?? e))) throw e;
    const m = await s.spreadsheets.get({ spreadsheetId: id, fields: 'sheets.properties(sheetId,title,gridProperties.rowCount)' });
    const p = m.data.sheets?.find((x) => x.properties?.title === hoja.replace(/^'|'$/g, ''))?.properties;
    if (!p) throw e;
    const faltan = Math.max(2000, fila - (p.gridProperties?.rowCount ?? 0) + 1000);
    await s.spreadsheets.batchUpdate({ spreadsheetId: id, requestBody: { requests: [{ appendDimension: { sheetId: p.sheetId, dimension: 'ROWS', length: faltan } }] } });
    return escribir();
  }
}
