import React, { useState } from 'react';
import { Page } from '../types';
import { 
  BookOpen, 
  ArrowLeft, 
  Leaf, 
  Recycle, 
  Trash2, 
  Layers, 
  Box, 
  FileText, 
  Coffee, 
  HelpCircle, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle, 
  Info, 
  Search, 
  Globe2, 
  Check, 
  ShieldCheck, 
  ArrowRight,
  TrendingDown,
  Wind,
  Droplets,
  Sun
} from 'lucide-react';
import { useTranslation } from '../contexts/LanguageContext';

interface EducationPageProps {
  onNavigate: (page: Page) => void;
}

interface MaterialGuide {
  id: string;
  category: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  correctBin: string;
  binColor: string;
  binBadge: string;
  cardBg: string;
  borderColor: string;
  accentText: string;
  examples: string[];
  tip: string;
  doList: string[];
  dontList: string[];
}

const MATERIAL_GUIDES: MaterialGuide[] = [
  {
    id: 'plastic',
    category: 'Plastic',
    title: 'Plastic Materials',
    icon: Box,
    correctBin: 'Plastic/Recyclable Bin',
    binColor: 'bg-blue-600',
    binBadge: 'bg-blue-100 text-blue-800 border-blue-200',
    cardBg: 'bg-blue-50/60',
    borderColor: 'border-blue-200',
    accentText: 'text-blue-700',
    examples: [
      'Plastic bottles',
      'Food containers',
      'Plastic packaging',
      'Shampoo bottles',
      'Milk & beverage jugs',
      'Rigid plastic caps'
    ],
    tip: 'Clean and dry recyclable plastic before disposal when possible.',
    doList: [
      'Rinse out food sauce or oily residues with a quick splash of water.',
      'Flatten bottles to save volumetric capacity in collection bins.',
      'Check resin codes (PET 1, HDPE 2, PP 5 are widely accepted).'
    ],
    dontList: [
      'Do not throw plastic containers full of food liquids into dry bins.',
      'Avoid mixing single-use thin film cling wraps with rigid bottles.'
    ]
  },
  {
    id: 'paper',
    category: 'Paper',
    title: 'Paper & Cardboard',
    icon: FileText,
    correctBin: 'Paper Bin',
    binColor: 'bg-amber-600',
    binBadge: 'bg-amber-100 text-amber-800 border-amber-200',
    cardBg: 'bg-amber-50/60',
    borderColor: 'border-amber-200',
    accentText: 'text-amber-800',
    examples: [
      'Newspapers',
      'Cardboard',
      'Notebooks',
      'Paper packaging',
      'Office paper',
      'Cardboard cartons'
    ],
    tip: 'Keep paper reasonably clean and dry for recycling.',
    doList: [
      'Flatten corrugated shipping boxes before placing in bin.',
      'Remove plastic tape or plastic bubble wraps from packages.',
      'Separate glossy leaflets from heavy cardboard.'
    ],
    dontList: [
      'Do not recycle greasy pizza box bottoms soaked in cheese/oil.',
      'Avoid mixing wet paper towels, napkins, or tissue papers.'
    ]
  },
  {
    id: 'metal',
    category: 'Metal',
    title: 'Metal & Aluminum',
    icon: Layers,
    correctBin: 'Metal Bin',
    binColor: 'bg-slate-700',
    binBadge: 'bg-slate-200 text-slate-800 border-slate-300',
    cardBg: 'bg-slate-100/70',
    borderColor: 'border-slate-300',
    accentText: 'text-slate-800',
    examples: [
      'Aluminium cans',
      'Metal containers',
      'Tin cans',
      'Clean aluminum foil',
      'Metal bottle caps',
      'Steel food tins'
    ],
    tip: 'Empty containers before recycling.',
    doList: [
      'Empty all liquid contents from beverage cans before disposal.',
      'Recycle clean aluminum foil rolled into a ball (golf-ball size or larger).',
      'Tuck metal lids inside clean tin food cans.'
    ],
    dontList: [
      'Do not leave chemical, paint, or toxic solvent cans in standard bins.',
      'Avoid crushing aerosol cans containing pressurized propellant.'
    ]
  },
  {
    id: 'glass',
    category: 'Glass',
    title: 'Glass Containers',
    icon: Recycle,
    correctBin: 'Glass Bin',
    binColor: 'bg-cyan-600',
    binBadge: 'bg-cyan-100 text-cyan-800 border-cyan-200',
    cardBg: 'bg-cyan-50/60',
    borderColor: 'border-cyan-200',
    accentText: 'text-cyan-800',
    examples: [
      'Glass bottles',
      'Glass jars',
      'Beverage glass containers',
      'Cosmetic glass bottles (rinsed)',
      'Food condiment jars'
    ],
    tip: 'Handle broken glass carefully and follow local disposal rules.',
    doList: [
      'Rinse food sauce or sticky dressing from jars before binning.',
      'Remove metal or plastic screw caps for separate dry sorting.',
      'Keep glass intact whenever possible for easy sorting.'
    ],
    dontList: [
      'Do not mix ceramic tableware, porcelain mugs, or mirrors with bottle glass.',
      'Never put broken light bulbs or tube lights into standard glass bins.'
    ]
  },
  {
    id: 'organic',
    category: 'Organic / Wet Waste',
    title: 'Organic & Kitchen Waste',
    icon: Coffee,
    correctBin: 'Wet Waste Bin',
    binColor: 'bg-emerald-600',
    binBadge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    cardBg: 'bg-emerald-50/60',
    borderColor: 'border-emerald-200',
    accentText: 'text-emerald-800',
    examples: [
      'Fruit and vegetable waste',
      'Food leftovers',
      'Kitchen waste',
      'Tea leaves & coffee grounds',
      'Eggshells',
      'Garden trimmings & plant clippings'
    ],
    tip: 'Separate organic waste from dry recyclables.',
    doList: [
      'Use a dedicated compostable bin or countertop green caddy.',
      'Drain excess gravies and liquid soups before disposing of solid scraps.',
      'Send to campus compost pits, vermiculture, or biogas digestors.'
    ],
    dontList: [
      'Never mix plastic wrappers, forks, or styrofoam containers into wet waste.',
      'Avoid dumping plastic bags with wet waste unless certified 100% compostable.'
    ]
  },
  {
    id: 'other',
    category: 'Other',
    title: 'Other & Residual Waste',
    icon: HelpCircle,
    correctBin: 'Dry Waste / Other Bin',
    binColor: 'bg-violet-700',
    binBadge: 'bg-violet-100 text-violet-800 border-violet-200',
    cardBg: 'bg-violet-50/60',
    borderColor: 'border-violet-200',
    accentText: 'text-violet-800',
    examples: [
      'Items that do not clearly belong to the above categories',
      'Multi-layer composite snack packaging (chips packets)',
      'Sanitary hygiene products',
      'Ceramic shards',
      'Worn out footwear & textiles'
    ],
    tip: 'Check local waste-management guidelines for special materials.',
    doList: [
      'Dispose of non-recyclable inert trash in designated residual waste bins.',
      'Check for specialized municipal E-Waste drives for old electronics/batteries.',
      'Wrap hazardous sharps securely before placing in disposal bins.'
    ],
    dontList: [
      'Do not mix battery packs, lithium cells, or fluorescent tubes with ordinary trash.',
      'Avoid mixing clean recyclable paper or bottles into residual trash.'
    ]
  }
];

interface VisualBinCategory {
  name: string;
  colorName: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeColor: string;
  binContainerColor: string;
  wasteExamples: string;
  explanation: string;
}

const VISUAL_BINS: VisualBinCategory[] = [
  {
    name: 'Wet Waste Bin',
    colorName: 'Green Bin',
    icon: Leaf,
    badgeColor: 'bg-emerald-600 text-white',
    binContainerColor: 'border-emerald-400 bg-emerald-50/90 text-emerald-950',
    wasteExamples: 'Fruit peels, vegetable scraps, cooked meal leftovers, tea leaves, eggshells, garden leaves',
    explanation: 'Designated strictly for biodegradable food scraps and organic materials converted into nutrient-rich compost or biogas.'
  },
  {
    name: 'Plastic/Recyclable Bin',
    colorName: 'Blue Bin',
    icon: Box,
    badgeColor: 'bg-blue-600 text-white',
    binContainerColor: 'border-blue-400 bg-blue-50/90 text-blue-950',
    wasteExamples: 'Water bottles, soda bottles, milk jugs, shampoo bottles, clean food tubs, detergent containers',
    explanation: 'Intended for non-biodegradable recyclable plastics processed at material recovery facilities for granulate re-melting.'
  },
  {
    name: 'Paper Bin',
    colorName: 'Blue / Yellow Bin',
    icon: FileText,
    badgeColor: 'bg-amber-600 text-white',
    binContainerColor: 'border-amber-400 bg-amber-50/90 text-amber-950',
    wasteExamples: 'Newspapers, corrugated boxes, study notebooks, printer paper, cardboard packaging, paper bags',
    explanation: 'Keeps dry cellulose fibers separated and uncontaminated so they can be pulped and manufactured into recycled paper.'
  },
  {
    name: 'Metal Bin',
    colorName: 'Gray / Silver Bin',
    icon: Layers,
    badgeColor: 'bg-slate-700 text-white',
    binContainerColor: 'border-slate-400 bg-slate-100 text-slate-900',
    wasteExamples: 'Aluminum soda cans, tin food cans, clean aluminum foil rolls, steel jar lids, metal bottle caps',
    explanation: 'Captures high-value infinitely recyclable metals that save up to 95% energy compared to smelting virgin ore.'
  },
  {
    name: 'Glass Bin',
    colorName: 'Teal / Blue Bin',
    icon: Recycle,
    badgeColor: 'bg-cyan-600 text-white',
    binContainerColor: 'border-cyan-400 bg-cyan-50/90 text-cyan-950',
    wasteExamples: 'Glass beverage bottles, condiment jars, jam jars, glass food containers (rinsed & clean)',
    explanation: 'Safely collects 100% recyclable cullet for bottle-to-bottle closed-loop remanufacturing without property loss.'
  },
  {
    name: 'Dry Waste / Other Bin',
    colorName: 'Black / Gray Bin',
    icon: Trash2,
    badgeColor: 'bg-violet-700 text-white',
    binContainerColor: 'border-violet-300 bg-violet-50/90 text-violet-950',
    wasteExamples: 'Multi-layer composite wrappers, chips packets, ceramic shards, inert dust, sanitary discards',
    explanation: 'Used for residual refuse and non-recyclables diverted toward safe engineered sanitary landfills or waste-to-energy.'
  }
];

export const EducationPage: React.FC<EducationPageProps> = ({ onNavigate }) => {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');

  const filteredGuides = MATERIAL_GUIDES.filter((guide) => {
    if (selectedCategoryFilter !== 'all' && guide.id !== selectedCategoryFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = guide.title.toLowerCase().includes(q);
      const matchCategory = guide.category.toLowerCase().includes(q);
      const matchExamples = guide.examples.some((ex) => ex.toLowerCase().includes(q));
      const matchTip = guide.tip.toLowerCase().includes(q);
      return matchTitle || matchCategory || matchExamples || matchTip;
    }
    return true;
  });

  return (
    <div id="waste-education-page" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-12">
      
      {/* Top Navigation Back Button */}
      <div>
        <button
          onClick={() => onNavigate('home')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-emerald-600 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t('navHome')}</span>
        </button>
      </div>

      {/* Main Educational Header Banner */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-b border-slate-100 pb-8">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 shadow-xs">
              <BookOpen className="w-7 h-7 stroke-[2.2]" />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                  {t('educationTitle')}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                  Campus &amp; Municipal Standards
                </span>
              </div>
              <p className="text-sm sm:text-base text-slate-600 max-w-3xl leading-relaxed">
                Learn the principles of source segregation, color-coded bin allocation, and material preparation. 
                Proper sorting prevents recycling contamination and preserves natural resources.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap self-start lg:self-auto">
            <button
              onClick={() => onNavigate('classifier')}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors flex items-center gap-2 shadow-xs cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{t('navClassifier')}</span>
            </button>
            <button
              onClick={() => onNavigate('monitor')}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4 text-blue-600" />
              <span>{t('navMonitor')}</span>
            </button>
          </div>
        </div>

        {/* Search and Category Filter Toolbar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search waste item (e.g. plastic bottle, cardboard, tin can, tea bags)..."
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-xs focus:bg-white focus:ring-2 focus:ring-emerald-500 transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 text-xs font-bold"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 text-xs">
            <button
              type="button"
              onClick={() => setSelectedCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer ${
                selectedCategoryFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All (6 Streams)
            </button>
            {MATERIAL_GUIDES.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedCategoryFilter(g.id)}
                className={`px-3 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  selectedCategoryFilter === g.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {g.category}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 1: THE 6 SPECIFIC WASTE MATERIAL CARDS */}
      <section id="waste-material-categories" className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Waste Material Segregation Guide
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Specific disposal requirements, accepted examples, and recycling recommendations for each stream.
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg self-start sm:self-auto">
            {filteredGuides.length} Categories Displayed
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredGuides.map((guide) => {
            const Icon = guide.icon;

            return (
              <div
                key={guide.id}
                id={`guide-card-${guide.id}`}
                className={`p-6 rounded-3xl border-2 ${guide.borderColor} ${guide.cardBg} flex flex-col justify-between space-y-5 shadow-2xs hover:shadow-sm transition-all`}
              >
                <div className="space-y-4">
                  
                  {/* Category Title & Icon */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-center shrink-0">
                        <Icon className={`w-6 h-6 ${guide.accentText}`} />
                      </div>
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900 leading-tight">
                          {guide.title}
                        </h3>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {guide.category} Stream
                        </span>
                      </div>
                    </div>

                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${guide.binBadge}`}>
                      {guide.category}
                    </span>
                  </div>

                  {/* Correct Bin Specification */}
                  <div className="p-3 rounded-2xl bg-white border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Correct Bin:
                    </span>
                    <div className="flex items-center gap-2">
                      <span className={`w-3 h-3 rounded-full shrink-0 ${guide.binColor}`} />
                      <span className="font-extrabold text-xs text-slate-900">
                        {guide.correctBin}
                      </span>
                    </div>
                  </div>

                  {/* Examples List */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wider block">
                      Common Examples:
                    </span>
                    <ul className="space-y-1 text-xs text-slate-700 bg-white/70 p-3 rounded-2xl border border-slate-200/60">
                      {guide.examples.map((item, idx) => (
                        <li key={idx} className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Specific Tip */}
                  <div className="p-3 rounded-2xl bg-white border border-slate-200/80 space-y-1 text-xs">
                    <div className="flex items-center gap-1.5 font-bold text-slate-800">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>Segregation Tip:</span>
                    </div>
                    <p className="text-slate-600 text-[11px] leading-relaxed">
                      {guide.tip}
                    </p>
                  </div>

                  {/* Best Practices Checkpoints */}
                  <div className="space-y-1 text-[11px] text-slate-600 pt-1">
                    <span className="font-bold text-slate-800 block text-xs mb-1">
                      Good Practices:
                    </span>
                    {guide.doList.slice(0, 2).map((item, idx) => (
                      <div key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span className="leading-snug">{item}</span>
                      </div>
                    ))}
                  </div>

                </div>

                <div className="pt-3 border-t border-slate-200/70 flex items-center justify-between">
                  <span className="text-[10px] text-slate-400 font-medium">Standardized Stream</span>
                  <button
                    onClick={() => onNavigate('classifier')}
                    className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 cursor-pointer"
                  >
                    <span>Classify now</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 2: "Which Bin Should I Use?" */}
      <section id="which-bin-should-i-use" className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-10 shadow-xs space-y-8">
        <div className="border-b border-slate-100 pb-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <Trash2 className="w-6 h-6 stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                Which Bin Should I Use?
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Visual guide to municipal and campus color-coded waste segregation receptacles
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {VISUAL_BINS.map((bin) => {
            const Icon = bin.icon;

            return (
              <div
                key={bin.name}
                className={`p-6 rounded-3xl border-2 ${bin.binContainerColor} space-y-4 flex flex-col justify-between shadow-2xs hover:shadow-xs transition-all`}
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2.5 rounded-2xl bg-white shadow-2xs border border-slate-200">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-extrabold text-base leading-tight">
                          {bin.name}
                        </h3>
                        <span className="text-xs font-bold opacity-80 block mt-0.5">
                          {bin.colorName}
                        </span>
                      </div>
                    </div>

                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${bin.badgeColor}`}>
                      Official
                    </span>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider opacity-70 block">
                      Short Explanation:
                    </span>
                    <p className="text-xs leading-relaxed font-medium">
                      {bin.explanation}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-white/90 border border-slate-200/80 space-y-1 text-xs">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      Accepted Waste Examples:
                    </span>
                    <p className="font-semibold text-slate-800 leading-snug">
                      {bin.wasteExamples}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] opacity-75">
                  <span>Standard Municipal Receptacle</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 3: "Why Waste Segregation Matters" */}
      <section id="why-waste-segregation-matters" className="bg-slate-900 text-white rounded-3xl p-6 sm:p-10 shadow-lg space-y-8">
        <div className="border-b border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
              <Globe2 className="w-6 h-6 stroke-[2.2]" />
            </div>
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight text-white">
                Why Waste Segregation Matters
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                The ecological, health, and economic advantages of sorting waste directly at the point of origin
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          
          {/* Benefit 1 */}
          <div className="p-5 rounded-2xl bg-slate-800/80 border border-slate-700/80 space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center border border-rose-500/30">
              <TrendingDown className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-white">
              Reduces Landfill Waste
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Diverts tons of valuable materials away from overburdened municipal dumpsites, significantly lowering methane emissions and landfill footprint.
            </p>
          </div>

          {/* Benefit 2 */}
          <div className="p-5 rounded-2xl bg-slate-800/80 border border-slate-700/80 space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center border border-blue-500/30">
              <Recycle className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-white">
              Improves Recycling
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Enables material recovery facilities to process clean plastic, paper, metal, and glass into secondary raw goods without prohibitive sorting costs.
            </p>
          </div>

          {/* Benefit 3 */}
          <div className="p-5 rounded-2xl bg-slate-800/80 border border-slate-700/80 space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
              <Leaf className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-white">
              Supports Composting
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Uncontaminated organic scraps convert efficiently into nutrient-rich soil humus, bio-fertilizer, and clean biogas for university or campus gardens.
            </p>
          </div>

          {/* Benefit 4 */}
          <div className="p-5 rounded-2xl bg-slate-800/80 border border-slate-700/80 space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
              <Droplets className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-white">
              Keeps Materials Cleaner
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Prevents wet food remnants and grease from spoiling clean paper, cardboard, and textiles, safeguarding their commercial recyclability.
            </p>
          </div>

          {/* Benefit 5 */}
          <div className="p-5 rounded-2xl bg-slate-800/80 border border-slate-700/80 space-y-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-500/20 text-teal-400 flex items-center justify-center border border-teal-500/30">
              <Sun className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-white">
              Creates Cleaner Environment
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Reduces toxic groundwater leachate, eliminates open garbage fires, supports sanitation workers, and builds sustainable, circular campuses.
            </p>
          </div>

        </div>

        {/* Small Notice Requirement */}
        <div className="p-4 rounded-2xl bg-slate-800 border border-slate-700 text-xs text-slate-300 flex items-start gap-3">
          <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="text-white">Important Municipal Notice: </strong>
            Waste rules can vary by local municipality. Follow your local waste-management guidelines.
          </p>
        </div>
      </section>

      {/* Footer Navigation CTA */}
      <div className="p-8 rounded-3xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row items-center justify-between gap-6">
        <div className="space-y-1 text-center sm:text-left">
          <h3 className="text-lg font-extrabold text-emerald-950">
            Ready to test your waste segregation in action?
          </h3>
          <p className="text-xs text-emerald-800 max-w-xl">
            Use the SmartWaste AI multimodal camera to automatically identify any waste item and receive real-time municipal bin suggestions.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => onNavigate('classifier')}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors flex items-center gap-2 shadow-xs cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>Open Waste Classifier</span>
          </button>
          <button
            onClick={() => onNavigate('home')}
            className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-900 font-semibold text-xs transition-colors cursor-pointer"
          >
            Home Overview
          </button>
        </div>
      </div>

    </div>
  );
};
