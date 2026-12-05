import { BinAnalysisResult } from '../types';

export class BinMonitorService {
  async analyzeBin(
    imageBase64: string,
    options?: { binId?: string; saveEstimate?: boolean }
  ): Promise<BinAnalysisResult> {
    const response = await fetch('/api/analyze-bin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({
        image: imageBase64,
        binId: options?.binId,
        saveEstimate: Boolean(options?.saveEstimate),
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `Optical bin inspection failed (HTTP ${response.status}).`);
    }

    return {
      id: data.id || `est-${Date.now()}`,
      timestamp: data.timestamp || Date.now(),
      fillPercentage: typeof data.fillPercentage === 'number' ? data.fillPercentage : 0,
      status: data.status || 'Low',
      action: data.action || 'Bin has sufficient space.',
      isClearBinView: data.isClearBinView !== false,
      capacitySource: 'estimated',
      sourceLabel: data.sourceLabel || 'Estimated (AI Visual Inspection — not physical IoT sensor)',
      persistedToBin: Boolean(data.persistedToBin),
      message: data.message,
      imageUrl: imageBase64,
    };
  }
}

export const defaultBinMonitorService = new BinMonitorService();
