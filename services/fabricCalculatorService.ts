import { formatDigits } from "../types";

export type GarmentType =
  | "trousers"
  | "shirt"
  | "suit"
  | "thobe"
  | "jacket"
  | "vest";

export type MeasurementUnit = "cm" | "inch";

export type PatternMatching = "none" | "stripe" | "plaid";

export interface GarmentConfig {
  id: GarmentType;
  name: string;
  shortName: string;
  iconName: string;
  hasSleeve: boolean;
  hasLining: boolean;
  defaultExtraCm: number;
  widthLabel: string;
  lengthLabel: string;
  presets: Record<
    "M" | "L" | "XL" | "XXL",
    { lengthCm: number; widthCm: number; sleeveCm?: number }
  >;
}

export const GARMENT_CONFIGS: Record<GarmentType, GarmentConfig> = {
  trousers: {
    id: "trousers",
    name: "بنطلون رجالي / قماش",
    shortName: "بنطلون",
    iconName: "Scissors",
    hasSleeve: false,
    hasLining: false,
    defaultExtraCm: 15,
    widthLabel: "محيط الهانش / الأرداف",
    lengthLabel: "طول البنطلون الكلي",
    presets: {
      M: { lengthCm: 100, widthCm: 104 },
      L: { lengthCm: 104, widthCm: 112 },
      XL: { lengthCm: 108, widthCm: 120 },
      XXL: { lengthCm: 112, widthCm: 130 },
    },
  },
  shirt: {
    id: "shirt",
    name: "قميص كلاسيك / كاجوال",
    shortName: "قميص",
    iconName: "Shirt",
    hasSleeve: true,
    hasLining: false,
    defaultExtraCm: 15,
    widthLabel: "محيط الصدر",
    lengthLabel: "طول القميص",
    presets: {
      M: { lengthCm: 76, widthCm: 102, sleeveCm: 63 },
      L: { lengthCm: 80, widthCm: 110, sleeveCm: 65 },
      XL: { lengthCm: 84, widthCm: 120, sleeveCm: 67 },
      XXL: { lengthCm: 88, widthCm: 132, sleeveCm: 69 },
    },
  },
  suit: {
    id: "suit",
    name: "بدلة كاملة (جاكيت + بنطلون)",
    shortName: "بدلة كاملة",
    iconName: "Briefcase",
    hasSleeve: true,
    hasLining: true,
    defaultExtraCm: 25,
    widthLabel: "محيط الصدر / الهانش",
    lengthLabel: "طول الجاكيت",
    presets: {
      M: { lengthCm: 76, widthCm: 106, sleeveCm: 64 },
      L: { lengthCm: 79, widthCm: 114, sleeveCm: 66 },
      XL: { lengthCm: 82, widthCm: 124, sleeveCm: 68 },
      XXL: { lengthCm: 86, widthCm: 136, sleeveCm: 70 },
    },
  },
  thobe: {
    id: "thobe",
    name: "ثوب / جلابية / دشداشة",
    shortName: "ثوب",
    iconName: "Layers",
    hasSleeve: true,
    hasLining: false,
    defaultExtraCm: 20,
    widthLabel: "محيط الصدر / العرض",
    lengthLabel: "طول الثوب من الكتف للكعب",
    presets: {
      M: { lengthCm: 140, widthCm: 115, sleeveCm: 60 },
      L: { lengthCm: 145, widthCm: 125, sleeveCm: 62 },
      XL: { lengthCm: 150, widthCm: 135, sleeveCm: 64 },
      XXL: { lengthCm: 155, widthCm: 145, sleeveCm: 66 },
    },
  },
  jacket: {
    id: "jacket",
    name: "جاكيت بليزر / سبور",
    shortName: "جاكيت بليزر",
    iconName: "Shield",
    hasSleeve: true,
    hasLining: true,
    defaultExtraCm: 20,
    widthLabel: "محيط الصدر",
    lengthLabel: "طول الجاكيت",
    presets: {
      M: { lengthCm: 75, widthCm: 104, sleeveCm: 63 },
      L: { lengthCm: 78, widthCm: 112, sleeveCm: 65 },
      XL: { lengthCm: 81, widthCm: 122, sleeveCm: 67 },
      XXL: { lengthCm: 85, widthCm: 134, sleeveCm: 69 },
    },
  },
  vest: {
    id: "vest",
    name: "صديري / فيست بدلة",
    shortName: "صديري",
    iconName: "Bookmark",
    hasSleeve: false,
    hasLining: true,
    defaultExtraCm: 10,
    widthLabel: "محيط الصدر",
    lengthLabel: "طول الصديري",
    presets: {
      M: { lengthCm: 58, widthCm: 100 },
      L: { lengthCm: 62, widthCm: 108 },
      XL: { lengthCm: 66, widthCm: 116 },
      XXL: { lengthCm: 70, widthCm: 126 },
    },
  },
};

export interface BoltOption {
  widthCm: number;
  label: string;
  description: string;
}

export const BOLT_OPTIONS: BoltOption[] = [
  {
    widthCm: 150,
    label: "150 سم (عرضين قياسي)",
    description: "الأكثر انتشاراً في أقمشة البدل والقمصان والبنطلونات (58-60 بوصة)",
  },
  {
    widthCm: 140,
    label: "140 سم (عرضين صوف/إيطالي)",
    description: "شائع في الأصواف المستوردة والأقمشة الشتوية (54-56 بوصة)",
  },
  {
    widthCm: 115,
    label: "115 سم (عرض وسط)",
    description: "شائع في أقمشة الثياب والأقطان الخفيفة (44-45 بوصة)",
  },
  {
    widthCm: 90,
    label: "90 سم (عرض مفرد / طاقة واحدة)",
    description: "الأقمشة الضيقة التقليدية (36 بوصة) وتحتاج ضعف الطول عادة",
  },
];

export interface FabricCalculationInput {
  garmentType: GarmentType;
  unit: MeasurementUnit;
  length: number;
  width: number;
  sleeve?: number;
  quantity: number;
  rollWidthCm: number;
  extraAllowanceCm: number;
  patternMatching: PatternMatching;
  shrinkagePercent: number;
  includeLining?: boolean;
  pricePerMeter?: number;
  fabricName?: string;
}

export interface FabricCalculationResult {
  garmentType: GarmentType;
  isValidDimensions: boolean;
  exactMeters: number;
  recommendedMeters: number;
  yards: number;
  liningMeters: number;
  panelsCount: number;
  panelsLayoutDescription: string;
  estimatedCost: number;
  unitCost: number;
  shrinkageMetersBuffer: number;
  patternMetersBuffer: number;
  boltFitNote: string;
  usableBoltWidthCm: number;
  diagramPieces: Array<{
    name: string;
    widthPercent: number;
    lengthPercent: number;
    xPercent: number;
    yPercent: number;
    color: string;
  }>;
}

export interface CutListItem {
  id: string;
  name: string;
  garmentType: GarmentType;
  quantity: number;
  dimensionsSummary: string;
  recommendedMeters: number;
  yards: number;
  liningMeters: number;
  pricePerMeter: number;
  totalCost: number;
  fabricName?: string;
  rollWidthCm: number;
  createdAt: string;
}

export const cmToInch = (cm: number): number => {
  if (!cm || isNaN(cm)) return 0;
  return Math.round((cm / 2.54) * 10) / 10;
};

export const inchToCm = (inch: number): number => {
  if (!inch || isNaN(inch)) return 0;
  return Math.round(inch * 2.54 * 10) / 10;
};

/**
 * تقريب الأمتار لأقرب ربع متر (0.25) لأمان الخياطة
 */
export const roundToQuarterMeter = (val: number): number => {
  if (val <= 0) return 0;
  return Math.ceil(val * 4) / 4;
};

export const calculateFabricRequirement = (
  input: FabricCalculationInput
): FabricCalculationResult => {
  const isInch = input.unit === "inch";
  const lengthCm = Math.max(0, isInch ? inchToCm(input.length) : input.length);
  const widthCm = Math.max(0, isInch ? inchToCm(input.width) : input.width);
  const sleeveCm = Math.max(
    0,
    isInch ? inchToCm(input.sleeve || 0) : input.sleeve || 0
  );
  const quantity = Math.max(1, input.quantity || 1);
  const rollWidthCm = input.rollWidthCm || 150;
  const usableWidthCm = Math.max(30, rollWidthCm - 4); // خصم 4 سم للبرسل والحواف
  const extraCm = Math.max(0, input.extraAllowanceCm);

  let singlePieceMeters = 0;
  let panelsCount = 1;
  let layoutNote = "";
  let boltFitNote = "";
  let liningMetersPerPiece = 0;
  const diagramPieces: FabricCalculationResult["diagramPieces"] = [];

  switch (input.garmentType) {
    case "trousers": {
      // البنطلون: يحتاج طول البنطلون + ثنية (15 سم) إذا كان العرض يكفي (عرض الحوض + براح < عرض القماش)
      // إذا كان الهانش عريضاً (> 125 سم) أو القماش ضيقاً (<= 115 سم) نحتاج طولاً ونصف أو طولين
      const halfCircumferenceWithEase = (widthCm / 2) + 12; // براح القص
      const fitsInSingleLength = rollWidthCm >= 135 && halfCircumferenceWithEase * 2 <= usableWidthCm;

      if (fitsInSingleLength) {
        panelsCount = 1;
        singlePieceMeters = (lengthCm + extraCm) / 100;
        layoutNote = "طول واحد متقابل (الأمام والخلف يخرجان متجاورين في العرض)";
        boltFitNote = `عرض التوب (${rollWidthCm} سم) يستوعب أرجل البنطلون بجانب بعضها، يكفي طول واحد مع ثنية الخياطة.`;
        diagramPieces.push(
          {
            name: "رجل أمامية 1",
            widthPercent: 24,
            lengthPercent: 88,
            xPercent: 2,
            yPercent: 4,
            color: "#3b82f6",
          },
          {
            name: "رجل أمامية 2",
            widthPercent: 24,
            lengthPercent: 88,
            xPercent: 27,
            yPercent: 4,
            color: "#3b82f6",
          },
          {
            name: "رجل خلفية 1",
            widthPercent: 23,
            lengthPercent: 92,
            xPercent: 52,
            yPercent: 2,
            color: "#2563eb",
          },
          {
            name: "رجل خلفية 2",
            widthPercent: 23,
            lengthPercent: 92,
            xPercent: 76,
            yPercent: 2,
            color: "#2563eb",
          }
        );
      } else if (rollWidthCm >= 115) {
        panelsCount = 1.5;
        singlePieceMeters = ((lengthCm + extraCm) * 1.5) / 100;
        layoutNote = "طول ونصف (الهانش عريض أو القماش متوسط، تداخل أطوال)";
        boltFitNote = `بسبب مقاس الهانش (${Math.round(widthCm)} سم) يُفضل أخذ طول ونصف للقص المريح بدون ضيق في الحجر.`;
        diagramPieces.push(
          {
            name: "الصدر والأرجل",
            widthPercent: 48,
            lengthPercent: 62,
            xPercent: 2,
            yPercent: 3,
            color: "#3b82f6",
          },
          {
            name: "الظهر والحجر",
            widthPercent: 48,
            lengthPercent: 62,
            xPercent: 51,
            yPercent: 3,
            color: "#2563eb",
          },
          {
            name: "الكمر والجيوب",
            widthPercent: 96,
            lengthPercent: 30,
            xPercent: 2,
            yPercent: 67,
            color: "#f59e0b",
          }
        );
      } else {
        panelsCount = 2;
        singlePieceMeters = ((lengthCm + extraCm) * 2) / 100;
        layoutNote = "طولان كاملان (عرض القماش 90 سم مفرد ضيق)";
        boltFitNote = `عرض القماش ضيق (${rollWidthCm} سم)، يلزم طولان كاملان لإخراج البنطلون وكمر الخصر.`;
        diagramPieces.push(
          {
            name: "الطول الأول (أمام)",
            widthPercent: 94,
            lengthPercent: 46,
            xPercent: 3,
            yPercent: 3,
            color: "#3b82f6",
          },
          {
            name: "الطول الثاني (خلف)",
            widthPercent: 94,
            lengthPercent: 46,
            xPercent: 3,
            yPercent: 51,
            color: "#2563eb",
          }
        );
      }
      break;
    }

    case "shirt": {
      // القميص: طول القميص + طول الكم + سماحية الياقة والأساور
      const effectiveSleeve = sleeveCm || 65;
      if (rollWidthCm >= 140) {
        panelsCount = 1;
        // عرضين: الصدر والظهر بجانب بعضهما، والكم يخرج بعدهما أو مكملاً
        singlePieceMeters = (lengthCm + effectiveSleeve + extraCm) / 100;
        layoutNote = "طول قميص + طول كم (عرض التوب 140-150 سم)";
        boltFitNote = `عرض التوب المزدوج يسمح بقص الصدر والظهر معاً، ثم الأكمام والياقة بطولها.`;
        diagramPieces.push(
          {
            name: "الظهر",
            widthPercent: 48,
            lengthPercent: 52,
            xPercent: 2,
            yPercent: 3,
            color: "#059669",
          },
          {
            name: "الصدر (يمين ويسار)",
            widthPercent: 48,
            lengthPercent: 52,
            xPercent: 51,
            yPercent: 3,
            color: "#10b981",
          },
          {
            name: "الأكمام (كم 1 وكم 2)",
            widthPercent: 65,
            lengthPercent: 40,
            xPercent: 2,
            yPercent: 57,
            color: "#34d399",
          },
          {
            name: "الياقة والأساور",
            widthPercent: 30,
            lengthPercent: 40,
            xPercent: 68,
            yPercent: 57,
            color: "#fbbf24",
          }
        );
      } else {
        panelsCount = 2;
        singlePieceMeters = (lengthCm * 2 + effectiveSleeve + extraCm) / 100;
        layoutNote = "طولان + كم (قماش عرض واحد أو مقاسات خاصة)";
        boltFitNote = `نظراً لضيق القماش (${rollWidthCm} سم)، يحتاج الصدر والظهر إلى أطوال متتالية تليها الأكمام.`;
        diagramPieces.push(
          {
            name: "طول الصدر",
            widthPercent: 94,
            lengthPercent: 32,
            xPercent: 3,
            yPercent: 2,
            color: "#059669",
          },
          {
            name: "طول الظهر",
            widthPercent: 94,
            lengthPercent: 32,
            xPercent: 3,
            yPercent: 35,
            color: "#10b981",
          },
          {
            name: "الأكمام والياقة",
            widthPercent: 94,
            lengthPercent: 30,
            xPercent: 3,
            yPercent: 68,
            color: "#34d399",
          }
        );
      }
      break;
    }

    case "suit": {
      // البدلة الكاملة (جاكيت + بنطلون)
      const effectiveSleeve = sleeveCm || 65;
      const jacketLength = lengthCm || 78;
      const trousersLengthEst = 105; // تقدير بنطلون قياسي
      if (rollWidthCm >= 140) {
        // جاكيت (طول جاكيت + كم) + بنطلون (طول بنطلون) + ربع متر كول وبطانات
        const jacketMeters = (jacketLength + effectiveSleeve + 25) / 100;
        const trousersMeters = (trousersLengthEst + 15) / 100;
        singlePieceMeters = jacketMeters + trousersMeters;
        if (widthCm > 125) singlePieceMeters += 0.35;
        layoutNote = "طقم بدلة كامل (طول جاكيت + كم + طول بنطلون)";
        boltFitNote = `عرض 150 سم: يستوعب الجاكيت بطوله وأكمامه، وبنطلون الطقم بجانب بعضه.`;
        liningMetersPerPiece = jacketLength > 0 ? (jacketLength + effectiveSleeve + 15) / 100 : 2.0;
        diagramPieces.push(
          {
            name: "الجاكيت (صدر وظهر)",
            widthPercent: 96,
            lengthPercent: 44,
            xPercent: 2,
            yPercent: 2,
            color: "#4f46e5",
          },
          {
            name: "أكمام الجاكيت والكول",
            widthPercent: 96,
            lengthPercent: 24,
            xPercent: 2,
            yPercent: 47,
            color: "#6366f1",
          },
          {
            name: "بنطلون البدلة",
            widthPercent: 96,
            lengthPercent: 26,
            xPercent: 2,
            yPercent: 72,
            color: "#3b82f6",
          }
        );
      } else {
        singlePieceMeters = 4.2;
        if (widthCm > 125) singlePieceMeters += 0.6;
        layoutNote = "قماش ضيق يحتاج أطوال متتالية مضاعفة";
        boltFitNote = `البدلة الكاملة على قماش أقل من 140 سم تستهلك ما لا يقل عن 4 إلى 4.5 أمتار.`;
        liningMetersPerPiece = 2.5;
        diagramPieces.push(
          {
            name: "صدر وظهر الجاكيت (متتابع)",
            widthPercent: 94,
            lengthPercent: 32,
            xPercent: 3,
            yPercent: 2,
            color: "#4f46e5",
          },
          {
            name: "الأكمام والياقة والجيوب",
            widthPercent: 94,
            lengthPercent: 26,
            xPercent: 3,
            yPercent: 36,
            color: "#6366f1",
          },
          {
            name: "بنطلون البدلة (طولين)",
            widthPercent: 94,
            lengthPercent: 34,
            xPercent: 3,
            yPercent: 64,
            color: "#3b82f6",
          }
        );
      }
      break;
    }

    case "thobe": {
      // الثوب / الجلابية: طول الثوب من الكتف * 2 + طول الأكمام والجيوب
      const effectiveSleeve = sleeveCm || 62;
      if (rollWidthCm >= 140) {
        // عرضين: طولين متداخلين للصدر والظهر والأكمام
        singlePieceMeters = (lengthCm * 2 + effectiveSleeve * 0.5 + extraCm) / 100;
        if (widthCm > 130) singlePieceMeters += 0.4;
        layoutNote = "طولان للثوب متداخلان في العرض المزدوج (عرض 140-150 سم)";
        boltFitNote = `يُقص وجه وظهر الثوب، وتخرج الأكمام والخرائط والياقة من البواقي المتبقية من العرض.`;
        diagramPieces.push(
          {
            name: "وجه الثوب والردة",
            widthPercent: 48,
            lengthPercent: 75,
            xPercent: 2,
            yPercent: 2,
            color: "#0284c7",
          },
          {
            name: "ظهر الثوب",
            widthPercent: 48,
            lengthPercent: 75,
            xPercent: 51,
            yPercent: 2,
            color: "#0ea5e9",
          },
          {
            name: "الأكمام والخرائط والجيوب",
            widthPercent: 96,
            lengthPercent: 20,
            xPercent: 2,
            yPercent: 78,
            color: "#38bdf8",
          }
        );
      } else {
        // قماش طاقة وسط أو ضيق (115 أو 90 سم - طاقة مفردة تقليدية)
        singlePieceMeters = (lengthCm * 2 + effectiveSleeve + extraCm + 20) / 100;
        if (rollWidthCm <= 90) singlePieceMeters = (lengthCm * 3 + effectiveSleeve) / 100;
        layoutNote = "طاقة تقليدية (تحتاج أطوال إضافية للبنادق والخرائط)";
        boltFitNote = `على عرض ${rollWidthCm} سم يلزم زيادة الأمتار لاستخراج الخرائط والبنادق الجانبية.`;
        diagramPieces.push(
          {
            name: "طول الوجه",
            widthPercent: 94,
            lengthPercent: 32,
            xPercent: 3,
            yPercent: 2,
            color: "#0284c7",
          },
          {
            name: "طول الظهر",
            widthPercent: 94,
            lengthPercent: 32,
            xPercent: 3,
            yPercent: 35,
            color: "#0ea5e9",
          },
          {
            name: "الأكمام والبنادق",
            widthPercent: 94,
            lengthPercent: 30,
            xPercent: 3,
            yPercent: 68,
            color: "#38bdf8",
          }
        );
      }
      break;
    }

    case "jacket": {
      const effectiveSleeve = sleeveCm || 65;
      const jacketLength = lengthCm || 76;
      if (rollWidthCm >= 140) {
        singlePieceMeters = (jacketLength + effectiveSleeve + extraCm) / 100;
        if (widthCm > 125) singlePieceMeters += 0.25;
        layoutNote = "طول جاكيت + طول كم (عرض 140-150 سم)";
        boltFitNote = `الصدر والظهر بجانب بعضهما والأكمام والكول في المساحة التالية.`;
        liningMetersPerPiece = (jacketLength + effectiveSleeve + 10) / 100;
        diagramPieces.push(
          {
            name: "ظهر الجاكيت",
            widthPercent: 44,
            lengthPercent: 54,
            xPercent: 2,
            yPercent: 3,
            color: "#7c3aed",
          },
          {
            name: "صدر الجاكيت والقلاب",
            widthPercent: 51,
            lengthPercent: 54,
            xPercent: 48,
            yPercent: 3,
            color: "#8b5cf6",
          },
          {
            name: "الأكمام العلوية والسفلية",
            widthPercent: 65,
            lengthPercent: 38,
            xPercent: 2,
            yPercent: 59,
            color: "#a78bfa",
          },
          {
            name: "الياقة والجيوب",
            widthPercent: 30,
            lengthPercent: 38,
            xPercent: 68,
            yPercent: 59,
            color: "#c4b5fd",
          }
        );
      } else {
        singlePieceMeters = (jacketLength * 2 + effectiveSleeve + extraCm) / 100;
        layoutNote = "طولان + كم (قماش ضيق)";
        boltFitNote = `يلزم أطوال متتابعة للصدر والظهر مع الأكمام.`;
        liningMetersPerPiece = 2.2;
        diagramPieces.push(
          {
            name: "طول ظهر الجاكيت",
            widthPercent: 94,
            lengthPercent: 32,
            xPercent: 3,
            yPercent: 2,
            color: "#7c3aed",
          },
          {
            name: "طول صدر الجاكيت",
            widthPercent: 94,
            lengthPercent: 32,
            xPercent: 3,
            yPercent: 36,
            color: "#8b5cf6",
          },
          {
            name: "الأكمام والكول والجيوب",
            widthPercent: 94,
            lengthPercent: 28,
            xPercent: 3,
            yPercent: 70,
            color: "#a78bfa",
          }
        );
      }
      break;
    }

    case "vest": {
      // الصديري: طول الصديري + 15 سم (وجه قماش وظهر بطانة عادة)
      singlePieceMeters = (lengthCm + extraCm) / 100;
      if (widthCm > 130) singlePieceMeters += 0.25;
      layoutNote = "طول واحد لوجه الصديري (الظهر يُقص من البطانة أو نفس القماش)";
      boltFitNote = `وجه الصديري والكمر والجيوب تكفي في طول واحد على عرض 140-150 سم.`;
      liningMetersPerPiece = (lengthCm + 15) / 100;
      diagramPieces.push(
        {
          name: "صدر الصديري يمين",
          widthPercent: 46,
          lengthPercent: 88,
          xPercent: 3,
          yPercent: 5,
          color: "#d97706",
        },
        {
          name: "صدر الصديري يسار",
          widthPercent: 46,
          lengthPercent: 88,
          xPercent: 51,
          yPercent: 5,
          color: "#f59e0b",
        }
      );
      break;
    }
  }

  const isValidDimensions = lengthCm > 0 && widthCm > 0;

  if (!isValidDimensions) {
    return {
      garmentType: input.garmentType,
      isValidDimensions: false,
      exactMeters: 0,
      recommendedMeters: 0,
      yards: 0,
      liningMeters: 0,
      panelsCount: 0,
      panelsLayoutDescription: "بانتظار إدخال الطول والعرض",
      estimatedCost: 0,
      unitCost: input.pricePerMeter || 0,
      shrinkageMetersBuffer: 0,
      patternMetersBuffer: 0,
      boltFitNote: "أدخل الطول والمحيط لحساب الأمتار المطلوبة وعرض مخطط التوزيع على التوب.",
      usableBoltWidthCm: usableWidthCm,
      diagramPieces,
    };
  }

  // 1. عامل النقشة والمطابقة (Pattern Matching Allowance)
  let patternFactor = 1.0;
  if (input.patternMatching === "stripe") patternFactor = 1.08; // +8% للمقلم
  else if (input.patternMatching === "plaid") patternFactor = 1.15; // +15% للكاروهات والمربعات

  // 2. عامل انكماش الغسيل (Shrinkage Allowance)
  const baseCalculatedMeters = singlePieceMeters * quantity;
  const patternMetersBuffer = baseCalculatedMeters * (patternFactor - 1);
  const shrinkageMetersBuffer =
    (baseCalculatedMeters + patternMetersBuffer) * ((input.shrinkagePercent || 0) / 100);

  const exactMeters = Math.max(
    0.5,
    baseCalculatedMeters + patternMetersBuffer + shrinkageMetersBuffer
  );
  const recommendedMeters = roundToQuarterMeter(exactMeters);
  const yards = Math.round(recommendedMeters * 1.09361 * 100) / 100;
  const totalLiningMeters = input.includeLining
    ? roundToQuarterMeter(liningMetersPerPiece * quantity)
    : 0;

  const unitCost = input.pricePerMeter || 0;
  const estimatedCost = Math.round(recommendedMeters * unitCost * 100) / 100;

  return {
    garmentType: input.garmentType,
    isValidDimensions: true,
    exactMeters: Math.round(exactMeters * 100) / 100,
    recommendedMeters,
    yards,
    liningMeters: totalLiningMeters,
    panelsCount: Math.round(panelsCount * 10) / 10,
    panelsLayoutDescription: layoutNote,
    estimatedCost,
    unitCost,
    shrinkageMetersBuffer: Math.round(shrinkageMetersBuffer * 100) / 100,
    patternMetersBuffer: Math.round(patternMetersBuffer * 100) / 100,
    boltFitNote,
    usableBoltWidthCm: usableWidthCm,
    diagramPieces,
  };
};

/**
 * توليد ملخص نصي أنيق للمشاركة في الواتساب أو الحافظة
 */
export const generateFabricSummaryText = (
  input: FabricCalculationInput,
  result: FabricCalculationResult,
  numStyle: "western" | "eastern" = "western",
  shopName = "مشغل الترزي"
): string => {
  const gConfig = GARMENT_CONFIGS[input.garmentType];
  const unitLabel = input.unit === "inch" ? "بوصة" : "سم";

  const lines: string[] = [
    `📐 *تقرير حاسبة القماش - ${shopName}*`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `• القطعة: ${gConfig.name}`,
    `• عدد القطع: ${formatDigits(input.quantity, numStyle)}`,
    `• الطول: ${formatDigits(input.length, numStyle)} ${unitLabel}`,
    `• العرض (${gConfig.widthLabel}): ${formatDigits(input.width, numStyle)} ${unitLabel}`,
  ];

  if (gConfig.hasSleeve && input.sleeve) {
    lines.push(`• طول الكم: ${formatDigits(input.sleeve, numStyle)} ${unitLabel}`);
  }

  lines.push(`• عرض التوب: ${formatDigits(input.rollWidthCm, numStyle)} سم`);

  if (input.patternMatching !== "none") {
    lines.push(
      `• نوع النقشة: ${input.patternMatching === "stripe" ? "مقلم (+8%)" : "كاروهات (+15%)"}`
    );
  }

  if (input.shrinkagePercent > 0) {
    lines.push(`• نسبة أمان الانكماش: %${formatDigits(input.shrinkagePercent, numStyle)}`);
  }

  if (input.fabricName) {
    lines.push(`• اسم القماش: ${input.fabricName}`);
  }

  lines.push(`━━━━━━━━━━━━━━━━━━━━`);
  lines.push(
    `✂️ *الكمية المطلوبة للقص:* ${formatDigits(result.recommendedMeters.toFixed(2), numStyle)} متر (${formatDigits(result.yards.toFixed(2), numStyle)} ياردة)`
  );

  if (result.liningMeters > 0) {
    lines.push(`🧥 *بطانة داخلية:* ${formatDigits(result.liningMeters.toFixed(2), numStyle)} متر`);
  }

  if (result.estimatedCost > 0) {
    lines.push(
      `💰 *التكلفة التقديرية للقماش:* ${formatDigits(result.estimatedCost.toFixed(2), numStyle)} ج.م (@ ${formatDigits(result.unitCost.toFixed(2), numStyle)} للمتر)`
    );
  }

  lines.push(`💡 *إرشاد القص:* ${result.boltFitNote}`);
  lines.push(`━━━━━━━━━━━━━━━━━━━━`);

  return lines.join("\n");
};

export const generateCutListSummaryText = (
  cutList: CutListItem[],
  numStyle: "western" | "eastern" = "western",
  shopName = "مشغل الترزي"
): string => {
  const totalMeters = cutList.reduce((acc, c) => acc + c.recommendedMeters, 0);
  const totalYards = totalMeters * 1.09361;
  const totalCost = cutList.reduce((acc, c) => acc + c.totalCost, 0);

  const lines: string[] = [
    `✂️ *دفعة قص القماش - ${shopName}*`,
    `━━━━━━━━━━━━━━━━━━━━`,
  ];

  cutList.forEach((item, idx) => {
    lines.push(
      `${formatDigits(idx + 1, numStyle)}. *${item.name}* — ${formatDigits(item.recommendedMeters.toFixed(2), numStyle)} م (${formatDigits(item.yards.toFixed(2), numStyle)} ياردة)`
    );
    lines.push(`   ${item.dimensionsSummary} · توب ${formatDigits(item.rollWidthCm, numStyle)} سم`);
    if (item.fabricName) {
      lines.push(`   القماش: ${item.fabricName}`);
    }
  });

  lines.push(`━━━━━━━━━━━━━━━━━━━━`);
  lines.push(
    `📦 *الإجمالي:* ${formatDigits(totalMeters.toFixed(2), numStyle)} متر (${formatDigits(totalYards.toFixed(2), numStyle)} ياردة)`
  );
  if (totalCost > 0) {
    lines.push(`💰 *إجمالي التكلفة التقديرية:* ${formatDigits(totalCost.toFixed(2), numStyle)} ج.م`);
  }

  return lines.join("\n");
};

const escapeHtml = (str: string): string =>
  String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * توليد كود HTML منسق لطباعة كشف قص القماش (حراري 80mm أو A4/A5)
 */
export const buildFabricEstimatePrintHtml = (
  input: FabricCalculationInput,
  result: FabricCalculationResult,
  cutList: CutListItem[] = [],
  shopName = "مشغل الترزي",
  shopPhone = "",
  numStyle: "western" | "eastern" = "western"
): string => {
  const gConfig = GARMENT_CONFIGS[input.garmentType];
  const unitLabel = input.unit === "inch" ? "بوصة" : "سم";
  const now = new Date();
  const dateStr = now.toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
  const timeStr = now.toLocaleTimeString("ar-EG", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const hasCutList = cutList.length > 0;
  const totalCutMeters = cutList.reduce((acc, c) => acc + c.recommendedMeters, 0);
  const totalCutCost = cutList.reduce((acc, c) => acc + c.totalCost, 0);
  const safeShopName = escapeHtml(shopName);
  const safeShopPhone = escapeHtml(shopPhone);
  const safeFabricName = escapeHtml(input.fabricName || "");

  return `
<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
  <meta charset="utf-8" />
  <title>كشف قص وحساب أمتار القماش</title>
  <style>
    @page {
      margin: 6mm;
      size: auto;
    }
    body {
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 12px;
      direction: rtl;
      font-size: 13px;
      line-height: 1.4;
    }
    .header {
      text-align: center;
      border-bottom: 2px dashed #94a3b8;
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .shop-title {
      font-size: 18px;
      font-weight: 800;
      margin: 0 0 4px 0;
    }
    .sub-title {
      font-size: 12px;
      color: #64748b;
      margin: 0;
    }
    .datetime {
      font-size: 11px;
      color: #64748b;
      margin-top: 4px;
    }
    .highlight-card {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 10px 12px;
      text-align: center;
      margin-bottom: 12px;
    }
    .highlight-label {
      font-size: 11px;
      font-weight: 700;
      color: #475569;
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    .highlight-val {
      font-size: 26px;
      font-weight: 900;
      color: #047857;
      letter-spacing: -0.5px;
    }
    .highlight-unit {
      font-size: 14px;
      font-weight: 700;
      color: #059669;
      margin-right: 4px;
    }
    .details-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
    }
    .details-table td {
      padding: 6px 4px;
      border-bottom: 1px solid #e2e8f0;
    }
    .details-table td.label {
      color: #64748b;
      font-weight: 600;
      width: 45%;
    }
    .details-table td.value {
      font-weight: 700;
      text-align: left;
      direction: ltr;
    }
    .cut-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 12px;
    }
    .cut-table th {
      background: #f1f5f9;
      padding: 6px 4px;
      border: 1px solid #cbd5e1;
      font-weight: 700;
      text-align: center;
    }
    .cut-table td {
      padding: 6px 4px;
      border: 1px solid #e2e8f0;
      text-align: center;
    }
    .footer-note {
      font-size: 11px;
      color: #475569;
      background: #f8fafc;
      padding: 8px;
      border-radius: 6px;
      margin-top: 10px;
      line-height: 1.4;
    }
    .footer-sign {
      margin-top: 16px;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: #64748b;
      border-top: 1px solid #e2e8f0;
      padding-top: 8px;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1 class="shop-title">${safeShopName}</h1>
    <p class="sub-title">سند تقدير واحتساب أمتار القماش للقص</p>
    ${safeShopPhone ? `<div class="sub-title">هاتف: ${safeShopPhone}</div>` : ""}
    <div class="datetime">${dateStr} · ${timeStr}</div>
  </div>

  <div class="highlight-card">
    <div class="highlight-label">الكمية المقترحة للقص بأمان</div>
    <div>
      <span class="highlight-val">${formatDigits(result.recommendedMeters.toFixed(2), numStyle)}</span>
      <span class="highlight-unit">متر</span>
      <span style="font-size: 12px; color: #64748b; margin-right: 6px;">(${formatDigits(result.yards.toFixed(2), numStyle)} ياردة)</span>
    </div>
    ${
      result.estimatedCost > 0
        ? `<div style="margin-top: 4px; font-weight: 700; color: #1e293b; font-size: 12px;">التكلفة التقديرية: ${formatDigits(result.estimatedCost.toFixed(2), numStyle)} ج.م (${formatDigits(result.unitCost.toFixed(2), numStyle)} ج.م / م)</div>`
        : ""
    }
  </div>

  <table class="details-table">
    <tr>
      <td class="label">نوع القطعة</td>
      <td class="value">${gConfig.name}</td>
    </tr>
    <tr>
      <td class="label">عدد القطع</td>
      <td class="value">${formatDigits(input.quantity, numStyle)}</td>
    </tr>
    <tr>
      <td class="label">طول القطعة</td>
      <td class="value">${formatDigits(input.length, numStyle)} ${unitLabel}</td>
    </tr>
    <tr>
      <td class="label">${gConfig.widthLabel}</td>
      <td class="value">${formatDigits(input.width, numStyle)} ${unitLabel}</td>
    </tr>
    ${
      gConfig.hasSleeve && input.sleeve
        ? `<tr>
            <td class="label">طول الكم</td>
            <td class="value">${formatDigits(input.sleeve, numStyle)} ${unitLabel}</td>
          </tr>`
        : ""
    }
    <tr>
      <td class="label">عرض التوب</td>
      <td class="value">${formatDigits(input.rollWidthCm, numStyle)} سم</td>
    </tr>
    ${
      input.patternMatching !== "none"
        ? `<tr>
            <td class="label">نوع النقشة</td>
            <td class="value">${input.patternMatching === "stripe" ? "مقلم (+8%)" : "كاروهات (+15%)"}</td>
          </tr>`
        : ""
    }
    ${
      input.shrinkagePercent > 0
        ? `<tr>
            <td class="label">نسبة أمان الانكماش</td>
            <td class="value">%${formatDigits(input.shrinkagePercent, numStyle)}</td>
          </tr>`
        : ""
    }
    ${
      result.liningMeters > 0
        ? `<tr>
            <td class="label">بطانة داخلية مقترحة</td>
            <td class="value">${formatDigits(result.liningMeters.toFixed(2), numStyle)} متر</td>
          </tr>`
        : ""
    }
    ${
      safeFabricName
        ? `<tr>
            <td class="label">اسم القماش المختار</td>
            <td class="value">${safeFabricName}</td>
          </tr>`
        : ""
    }
  </table>

  ${
    hasCutList
      ? `
    <div style="margin-top: 14px; font-weight: 700; font-size: 13px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px;">
      قائمة القطع المجمعة للقص (${formatDigits(cutList.length, numStyle)} قطع)
    </div>
    <table class="cut-table">
      <thead>
        <tr>
          <th>#</th>
          <th>القطعة</th>
          <th>العدد</th>
          <th>المقاسات</th>
          <th>الأمتار</th>
          <th>التكلفة</th>
        </tr>
      </thead>
      <tbody>
        ${cutList
          .map(
            (c, i) => `
          <tr>
            <td>${formatDigits(i + 1, numStyle)}</td>
            <td style="text-align: right; font-weight: 600;">${escapeHtml(c.name)}</td>
            <td>${formatDigits(c.quantity, numStyle)}</td>
            <td style="font-size: 11px;">${escapeHtml(c.dimensionsSummary)}</td>
            <td style="font-weight: 700;">${formatDigits(c.recommendedMeters.toFixed(2), numStyle)} م</td>
            <td>${c.totalCost > 0 ? `${formatDigits(c.totalCost.toFixed(2), numStyle)} ج.م` : "—"}</td>
          </tr>
        `
          )
          .join("")}
      </tbody>
      <tfoot>
        <tr style="background: #f8fafc; font-weight: 800;">
          <td colspan="4" style="text-align: right; padding: 6px;">الإجمالي الكلي للدفعة:</td>
          <td style="color: #047857; font-size: 13px;">${formatDigits(totalCutMeters.toFixed(2), numStyle)} م</td>
          <td>${totalCutCost > 0 ? `${formatDigits(totalCutCost.toFixed(2), numStyle)} ج.م` : "—"}</td>
        </tr>
      </tfoot>
    </table>
  `
      : ""
  }

  <div class="footer-note">
    <strong>توجيه الفصال:</strong> ${escapeHtml(result.boltFitNote)}
  </div>

  <div class="footer-sign">
    <div>توقيع المقصدار / الخياط: ......................</div>
    <div>استلام القماش: ......................</div>
  </div>
</body>
</html>
  `;
};
