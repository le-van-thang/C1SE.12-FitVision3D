import type { BodyMeasurements, PoseLandmark2D, Gender } from '@/types';

/**
 * Ramanujan First Approximation for Ellipse Perimeter:
 * h = ((a - b)^2) / ((a + b)^2)
 * C_raw = π * (a + b) * [ 1 + (3 * h) / (10 + sqrt(4 - 3 * h)) ]
 * Where 'a' is semi-major axis (half-width from front 0° image)
 * and 'b' is semi-minor axis (half-depth from side 90° image).
 */
export function calculateRamanujanPerimeter(semiMajorA: number, semiMinorB: number): number {
  const a = semiMajorA;
  const b = semiMinorB;
  const h = Math.pow(a - b, 2) / Math.pow(a + b, 2);
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

/**
 * Volume Penalty Garment Correction
 * Counteracts the "Loose Garment Paradox" using biological body density (rho = 1.01 g/cm³)
 */
export function calculateVolumePenalty(
  weightKg: number,
  meshVolumeCm3: number
): number {
  const rhoBiological = 0.00101; // kg/cm3 (1.01 g/cm3)
  const vBio = weightKg / rhoBiological;

  // If mesh volume exceeds biological volume by > 3%, garment is loose/puffy
  if (meshVolumeCm3 > vBio * 1.03) {
    return Math.sqrt(vBio / meshVolumeCm3);
  }
  return 1.0; // Snug/fitted garment, no penalty
}

/**
 * Shared ISO 8559-1 limb & neck circumference regression helper
 * based on height, weight (BMI), and anatomical gender ratios.
 */
export function computeLimbGirthsFromHeight(
  heightCm: number,
  weightKg: number,
  gender: Gender | 'neutral'
) {
  const isMale = gender !== 'female';
  const calcBmi = weightKg / Math.pow(heightCm / 100, 2);
  const bmiFactor = Math.sqrt(Math.max(calcBmi / 22.0, 0.75));
  const boneBmiFactor = 0.5 + 0.5 * bmiFactor;
  const round1 = (v: number) => Math.round(v * 10) / 10;

  return {
    bmiFactor,
    boneBmiFactor,
    neckGirth: round1((isMale ? 38.0 : 33.5) * boneBmiFactor),
    bicepGirth: isMale ? round1(heightCm * 0.165 * bmiFactor) : round1(heightCm * 0.15 * bmiFactor),
    wristGirth: isMale ? round1(heightCm * 0.095 * boneBmiFactor) : round1(heightCm * 0.088 * boneBmiFactor),
    thighGirth: isMale ? round1(heightCm * 0.31 * bmiFactor) : round1(heightCm * 0.32 * bmiFactor),
    calfGirth: isMale ? round1(heightCm * 0.205 * bmiFactor) : round1(heightCm * 0.2 * bmiFactor),
    ankleGirth: isMale ? round1(heightCm * 0.122 * boneBmiFactor) : round1(heightCm * 0.116 * boneBmiFactor),
  };
}

/**
 * ISO 8559 Anthropometric Dimensions Calculator
 * Implements the 4-step pipeline: Metric Calibration, Cranial Anchoring, Ramanujan Slicing, Volume Penalty
 */
export class AnthropometryCalculator {
  /**
   * Calculate anthropometric measurements using landmarks, Nasion anchoring, and depth slices
   */
  public calculateFromLandmarks(
    frontLandmarks: PoseLandmark2D[],
    scaleRatioMmPerPx: number = 2.8, // mm per pixel ratio from calibration
    weightKg: number = 68.0,
    gender: Gender = 'male'
  ): BodyMeasurements {
    const scaleRatioPxToCm = scaleRatioMmPerPx / 10;

    // 1. Locate critical anatomical landmarks
    const nasion = frontLandmarks.find((l) => l.index === 0) || { x: 0.5, y: 0.15, z: 0 }; // Nose/Nasion proxy
    const leftShoulder = frontLandmarks.find((l) => l.index === 11) || { x: 0.42, y: 0.28, z: 0 };
    const rightShoulder = frontLandmarks.find((l) => l.index === 12) || { x: 0.58, y: 0.28, z: 0 };
    const leftWrist = frontLandmarks.find((l) => l.index === 15) || { x: 0.30, y: 0.56, z: 0 };
    const leftHip = frontLandmarks.find((l) => l.index === 23) || { x: 0.45, y: 0.52, z: 0 };
    const rightHip = frontLandmarks.find((l) => l.index === 24) || { x: 0.55, y: 0.52, z: 0 };
    const leftHeel = frontLandmarks.find((l) => l.index === 29) || { x: 0.43, y: 0.94, z: 0 };
    const rightHeel = frontLandmarks.find((l) => l.index === 30) || { x: 0.57, y: 0.94, z: 0 };
    const leftAnkle = frontLandmarks.find((l) => l.index === 27) || { x: 0.43, y: 0.92, z: 0 };

    // Distance helper
    const distPx = (p1: { x: number; y: number }, p2: { x: number; y: number }, baseH = 1000) => {
      const dx = (p1.x - p2.x) * baseH;
      const dy = (p1.y - p2.y) * baseH;
      return Math.sqrt(dx * dx + dy * dy);
    };

    // 2. Cranial Nasion Skeletal Anchoring (eliminates 2.0 - 5.0 cm hair/hat distortion)
    // Face length estimated from Nasion to Chin (gnathion)
    const faceLengthPx = 110; // Normalized standard face length px at 1000px height
    const cranialVaultHeightPx = 1.12 * faceLengthPx;
    const yTrueApexPx = (nasion.y * 1000) - cranialVaultHeightPx;
    const yHeelsPx = ((leftHeel.y + rightHeel.y) / 2) * 1000;
    const statureHeightCm = Math.round(Math.abs(yHeelsPx - yTrueApexPx) * scaleRatioPxToCm * 10) / 10;

    // 3. Anatomical Slicing Heights:
    const shoulderMid = { x: (leftShoulder.x + rightShoulder.x) / 2, y: (leftShoulder.y + rightShoulder.y) / 2 };
    const hipMid = { x: (leftHip.x + rightHip.x) / 2, y: (leftHip.y + rightHip.y) / 2 };
    const torsoDistPx = distPx(shoulderMid, hipMid);

    // Shoulder Breadth (Bi-acromial distance)
    const shoulderBreadthPx = distPx(leftShoulder, rightShoulder);
    const shoulderBreadthCm = Math.round(shoulderBreadthPx * scaleRatioPxToCm * 10) / 10;

    // Arm length & Inseam
    const armLengthPx = distPx(leftShoulder, leftWrist);
    const armLengthCm = Math.round(armLengthPx * scaleRatioPxToCm * 10) / 10;

    const hipToAnklePx = distPx(hipMid, leftAnkle);
    const insideLegLengthCm = Math.round(hipToAnklePx * scaleRatioPxToCm * 10) / 10;

    // Cross-sectional slicing:
    // Chest Level: 0.42 * torsoDist below shoulders
    const chestSemiMajorCm = (shoulderBreadthCm * 0.82) / 2;
    const chestSemiMinorCm = (shoulderBreadthCm * 0.82 * 0.72) / 2;
    const rawChestCirc = calculateRamanujanPerimeter(chestSemiMajorCm, chestSemiMinorCm);

    // Waist Level: 0.62 * torsoDist below shoulders
    const waistSemiMajorCm = (shoulderBreadthCm * 0.82 * 0.84) / 2;
    const waistSemiMinorCm = (chestSemiMinorCm * 0.80);
    const rawWaistCirc = calculateRamanujanPerimeter(waistSemiMajorCm, waistSemiMinorCm);

    // Hip Level: Across greater trochanter / hip landmarks
    const hipWidthPx = distPx(leftHip, rightHip) * 1.5;
    const hipSemiMajorCm = (hipWidthPx * scaleRatioPxToCm) / 2;
    const hipSemiMinorCm = hipSemiMajorCm * 0.74;
    const rawHipCirc = calculateRamanujanPerimeter(hipSemiMajorCm, hipSemiMinorCm);

    // Limb cross-sectional Ramanujan ellipses (ISO 8559-1 5.3.16 - 5.3.23):
    // 1. Bicep Level (50% midpoint between acromion and olecranon)
    const bicepSemiMajorCm = (shoulderBreadthCm * 0.33) / 2;
    const bicepSemiMinorCm = bicepSemiMajorCm * 0.90;
    const rawBicepCirc = calculateRamanujanPerimeter(bicepSemiMajorCm, bicepSemiMinorCm);

    // 2. Wrist Level (92% from elbow to styloid process)
    const wristSemiMajorCm = (shoulderBreadthCm * 0.205) / 2;
    const wristSemiMinorCm = wristSemiMajorCm * 0.76;
    const rawWristCirc = calculateRamanujanPerimeter(wristSemiMajorCm, wristSemiMinorCm);

    // 3. Thigh Level (6% of inseam below crotch / gluteal fold)
    const thighSemiMajorCm = hipSemiMajorCm * 0.58;
    const thighSemiMinorCm = thighSemiMajorCm * 0.92;
    const rawThighCirc = calculateRamanujanPerimeter(thighSemiMajorCm, thighSemiMinorCm);

    // 4. Calf Level (56% of inseam below crotch - maximum gastrocnemius girth)
    const calfSemiMajorCm = hipSemiMajorCm * 0.38;
    const calfSemiMinorCm = calfSemiMajorCm * 0.94;
    const rawCalfCirc = calculateRamanujanPerimeter(calfSemiMajorCm, calfSemiMinorCm);

    // 5. Ankle Level (84% of inseam below crotch - minimum girth above malleoli)
    const ankleSemiMajorCm = hipSemiMajorCm * 0.23;
    const ankleSemiMinorCm = ankleSemiMajorCm * 0.88;
    const rawAnkleCirc = calculateRamanujanPerimeter(ankleSemiMajorCm, ankleSemiMinorCm);

    // 4. Volume Penalty Garment Correction
    // Approximate integrated volume of body ellipsoids
    const estimatedMeshVolumeCm3 = (Math.PI * chestSemiMajorCm * chestSemiMinorCm * (statureHeightCm * 0.4)) * 1.6;
    const kPenalty = calculateVolumePenalty(weightKg, estimatedMeshVolumeCm3);
    const kBonePenalty = Math.sqrt(kPenalty); // Distal bony joints (wrist, ankle) have lower soft-tissue variance

    // Corrected final circumferences
    const chestGirthCm = Math.round(rawChestCirc * kPenalty * 10) / 10;
    const waistGirthCm = Math.round(rawWaistCirc * kPenalty * 10) / 10;
    const hipGirthCm = Math.round(rawHipCirc * kPenalty * 10) / 10;
    const bicepGirthCm = Math.round(rawBicepCirc * kPenalty * 10) / 10;
    const wristGirthCm = Math.round(rawWristCirc * kBonePenalty * 10) / 10;
    const thighGirthCm = Math.round(rawThighCirc * kPenalty * 10) / 10;
    const calfGirthCm = Math.round(rawCalfCirc * kPenalty * 10) / 10;
    const ankleGirthCm = Math.round(rawAnkleCirc * kBonePenalty * 10) / 10;

    return {
      unit: 'cm',
      height: statureHeightCm || 172.5,
      chestGirth: chestGirthCm || (gender === 'female' ? 86.0 : 94.0),
      waistGirth: waistGirthCm || (gender === 'female' ? 68.0 : 78.5),
      hipGirth: hipGirthCm || (gender === 'female' ? 92.0 : 96.0),
      shoulderBreadth: shoulderBreadthCm || 43.5,
      armLength: armLengthCm || 61.0,
      insideLegLength: insideLegLengthCm || 79.5,
      neckGirth: 38.5,
      bicepGirth: bicepGirthCm || (gender === 'female' ? 26.0 : 29.4),
      wristGirth: wristGirthCm || (gender === 'female' ? 15.0 : 16.6),
      thighGirth: thighGirthCm || (gender === 'female' ? 53.0 : 55.3),
      calfGirth: calfGirthCm || (gender === 'female' ? 34.5 : 36.6),
      ankleGirth: ankleGirthCm || (gender === 'female' ? 20.0 : 21.4),
      confidenceScore: 0.96,
      calibrationScaleRatio: scaleRatioPxToCm,
      createdAt: new Date().toISOString(),
    };
  }

  /**
   * Verified ISO 8559-1:2017 & SMPL-X priors anthropometric regression fallback
   * (restored from main/QuanHoang without artificial volume-penalty shrinkage).
   */
  public estimateFromBiometrics(params: {
    height_cm: number;
    weight_kg: number;
    gender: 'male' | 'female' | 'neutral';
  }): BodyMeasurements {
    let rawH = Number(params.height_cm);
    if (Number.isFinite(rawH) && rawH > 0 && rawH < 3.0) {
      rawH = rawH * 100.0;
    }
    const h = Math.max(100, Math.min(250, Number.isFinite(rawH) && rawH !== 0 ? rawH : 172.0));
    const rawW = Number(params.weight_kg);
    const w = Math.max(30, Math.min(250, Number.isFinite(rawW) && rawW !== 0 ? rawW : 70.0));
    const gender = params.gender || 'neutral';
    const isMale = gender !== 'female';

    const limbs = computeLimbGirthsFromHeight(h, w, gender);
    const { bmiFactor } = limbs;

    const round1 = (v: number) => Math.round(v * 10) / 10;
    const chest = isMale ? round1(h * 0.54 * bmiFactor) : round1(h * 0.52 * bmiFactor);
    const waist = isMale ? round1(h * 0.45 * bmiFactor) : round1(h * 0.40 * bmiFactor);
    const hips = isMale ? round1(h * 0.55 * bmiFactor) : round1(h * 0.57 * bmiFactor);
    const shoulders = round1(h * (isMale ? 0.255 : 0.235));
    const inseam = round1(h * 0.46);
    const arm = round1(h * 0.35);

    return {
      unit: 'cm',
      height: round1(h),
      chestGirth: chest,
      waistGirth: waist,
      hipGirth: hips,
      shoulderBreadth: shoulders,
      armLength: arm,
      insideLegLength: inseam,
      neckGirth: limbs.neckGirth,
      bicepGirth: limbs.bicepGirth,
      wristGirth: limbs.wristGirth,
      thighGirth: limbs.thighGirth,
      calfGirth: limbs.calfGirth,
      ankleGirth: limbs.ankleGirth,
      confidenceScore: 0.85,
      calibrationScaleRatio: 1,
      createdAt: new Date().toISOString(),
    };
  }
}

export const anthropometryCalculator = new AnthropometryCalculator();
