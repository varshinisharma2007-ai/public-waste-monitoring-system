import { WasteCategory, RecommendedBin, WasteClassificationResult } from '../types';

export interface CategoryDetails {
  category: WasteCategory;
  recommendedBin: RecommendedBin;
  binColorClass: string;
  binBorderClass: string;
  binBadgeClass: string;
  recyclingRecommendation: string;
  environmentalTip: string;
  typicalItems: string[];
}

export const CATEGORY_MAPPINGS: Record<WasteCategory, CategoryDetails> = {
  Plastic: {
    category: 'Plastic',
    recommendedBin: 'Plastic/Recyclable Bin',
    binColorClass: 'bg-blue-600 text-white',
    binBorderClass: 'border-blue-300',
    binBadgeClass: 'bg-blue-50 text-blue-900 border-blue-200',
    recyclingRecommendation: 'Rinse off residual liquids or sauces and deposit clean plastic in the Plastic/Recyclable bin.',
    environmentalTip: 'Recycling 1 ton of plastic saves ~5,774 kWh of electricity and diverts significant non-biodegradable bulk from landfills.',
    typicalItems: ['PET water bottles', 'Milk jugs', 'Detergent containers', 'Rigid food tubs', 'Plastic caps'],
  },
  Paper: {
    category: 'Paper',
    recommendedBin: 'Paper Bin',
    binColorClass: 'bg-amber-600 text-white',
    binBorderClass: 'border-amber-300',
    binBadgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    recyclingRecommendation: 'Keep paper and corrugated cardboard dry and flattened before placing in the Paper bin.',
    environmentalTip: 'Recycling 1 ton of clean paper preserves ~17 mature trees and cuts water usage during pulp processing.',
    typicalItems: ['Cardboard boxes', 'Newspapers', 'Office paper', 'Notebooks', 'Paper cartons'],
  },
  Metal: {
    category: 'Metal',
    recommendedBin: 'Metal Bin',
    binColorClass: 'bg-slate-700 text-white',
    binBorderClass: 'border-slate-300',
    binBadgeClass: 'bg-slate-100 text-slate-900 border-slate-300',
    recyclingRecommendation: 'Empty cans completely and rinse out food residue before depositing into the Metal collection bin.',
    environmentalTip: 'Recycling aluminum cans uses 95% less energy than refining primary bauxite ore.',
    typicalItems: ['Aluminum cans', 'Tin food cans', 'Clean aluminum foil', 'Metal jar lids', 'Metal bottle caps'],
  },
  Glass: {
    category: 'Glass',
    recommendedBin: 'Glass Bin',
    binColorClass: 'bg-cyan-600 text-white',
    binBorderClass: 'border-cyan-300',
    binBadgeClass: 'bg-cyan-50 text-cyan-900 border-cyan-200',
    recyclingRecommendation: 'Rinse jars or bottles, remove metal lids, and deposit carefully in the designated Glass collection bin.',
    environmentalTip: 'Glass can be remelted indefinitely with zero degradation in structural quality or purity.',
    typicalItems: ['Glass beverage bottles', 'Condiment jars', 'Jam jars', 'Clean glass vials'],
  },
  'Organic/Wet Waste': {
    category: 'Organic/Wet Waste',
    recommendedBin: 'Wet Waste Bin',
    binColorClass: 'bg-emerald-600 text-white',
    binBorderClass: 'border-emerald-300',
    binBadgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-200',
    recyclingRecommendation: 'Drain excess liquid and place biodegradable scraps directly into the Wet Waste bin for composting or biogas recovery.',
    environmentalTip: 'Diverting organics from anoxic landfills avoids potent methane emissions and returns nutrients to soil.',
    typicalItems: ['Fruit & vegetable peels', 'Food scraps', 'Tea leaves & coffee grounds', 'Eggshells', 'Garden clippings'],
  },
  Other: {
    category: 'Other',
    recommendedBin: 'Dry Waste / Other Bin',
    binColorClass: 'bg-violet-700 text-white',
    binBorderClass: 'border-violet-300',
    binBadgeClass: 'bg-violet-50 text-violet-900 border-violet-200',
    recyclingRecommendation: 'Deposit non-recyclable composite packaging or inert discards in the Dry Waste / Other residual bin.',
    environmentalTip: 'Separating non-recyclable composites preserves clean paper and plastic bales from contamination.',
    typicalItems: ['Multi-layer snack wrappers', 'Ceramics', 'Rubber / worn textiles', 'Mixed residual refuse'],
  },
};

async function ensureRasterDataUrl(dataUrl: string): Promise<string> {
  if (!dataUrl.startsWith('data:image/svg')) {
    return dataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 400;
      canvas.height = img.naturalHeight || 400;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
        return;
      }
      resolve(dataUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export class GeminiWasteClassifier {
  async classify(imageDataUrl: string): Promise<WasteClassificationResult> {
    const rasterImage = await ensureRasterDataUrl(imageDataUrl);

    const response = await fetch('/api/classify-waste', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({
        image: rasterImage,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || `Classification request failed (HTTP ${response.status}).`);
    }

    const category: WasteCategory = data.wasteCategory || 'Other';
    const details = CATEGORY_MAPPINGS[category] || CATEGORY_MAPPINGS.Other;

    return {
      id: data.id || `cls-${Date.now()}`,
      timestamp: data.timestamp || Date.now(),
      category,
      confidence: typeof data.confidence === 'number' ? data.confidence : 90,
      recommendedBin: data.recommendedBin || details.recommendedBin,
      recyclingRecommendation: data.recyclingRecommendation || details.recyclingRecommendation,
      environmentalTip: data.environmentalTip || details.environmentalTip,
      explanation: data.explanation,
      imageUrl: imageDataUrl,
      itemName: data.detectedObjectName || category,
      suggestedBin: data.suggestedBin || null,
    };
  }
}

export const defaultClassifierService = new GeminiWasteClassifier();
