// Copyright (c) 2026 Aulenor LLC. All rights reserved.

import Foundation

// MARK: - Machine Learning, Information Theory & HPC Compute Estimation Engine

public struct InfoTheoryResult: Sendable, Equatable {
    public let entropyPBits: Double
    public let entropyQBits: Double
    public let crossEntropyBits: Double
    public let klDivergenceBits: Double
    public let jsDivergenceBits: Double
    public let perplexityP: Double
}

public struct TransformerMemoryEstimate: Sendable, Equatable {
    public let weightsGB: Double
    public let kvCacheGB: Double
    public let activationOverheadGB: Double
    public let totalInferenceGB: Double
    public let loraTrainingGB: Double
    public let fullAdamWTrainingGB: Double
}

public struct ComputeFLOPsEstimate: Sendable, Equatable {
    public let totalFLOPs: Double
    public let h100HoursAt40PctMFU: Double
    public let a100HoursAt40PctMFU: Double
    public let l4HoursAt35PctMFU: Double
}

public enum MLAndInfoTheoryEngine {
    // MARK: - Information Theory

    public static func analyzeDistributions(p rawP: [Double], q rawQ: [Double]) -> InfoTheoryResult? {
        let n = min(rawP.count, rawQ.count)
        guard n >= 2 else { return nil }
        let pClean = rawP.prefix(n).map { max(0, $0) }
        let qClean = rawQ.prefix(n).map { max(0, $0) }
        let sumP = pClean.reduce(0, +)
        let sumQ = qClean.reduce(0, +)
        guard sumP > 0, sumQ > 0 else { return nil }
        let p = pClean.map { $0 / sumP }
        let q = qClean.map { $0 / sumQ }

        let eps = 1e-12
        var hP = 0.0, hQ = 0.0, hPQ = 0.0, kl = 0.0, js = 0.0
        for i in 0..<n {
            let pi = p[i], qi = q[i]
            let mi = 0.5 * (pi + qi)
            if pi > 0 {
                hP -= pi * log2(pi)
                hPQ -= pi * log2(max(eps, qi))
                kl += pi * log2(pi / max(eps, qi))
                js += 0.5 * pi * log2(pi / max(eps, mi))
            }
            if qi > 0 {
                hQ -= qi * log2(qi)
                js += 0.5 * qi * log2(qi / max(eps, mi))
            }
        }
        return InfoTheoryResult(
            entropyPBits: hP,
            entropyQBits: hQ,
            crossEntropyBits: hPQ,
            klDivergenceBits: max(0, kl),
            jsDivergenceBits: max(0, js),
            perplexityP: pow(2.0, hP)
        )
    }

    // MARK: - LLM / Transformer VRAM & KV-Cache Estimator

    public static func estimateTransformerVRAM(
        parametersBillions: Double,
        bytesPerWeight: Double = 2.0,
        contextLength: Int = 8192,
        batchSize: Int = 1,
        numLayers: Int = 40,
        kvHeads: Int = 8,
        headDim: Int = 128,
        kvBytesPerElem: Double = 2.0
    ) -> TransformerMemoryEstimate? {
        guard parametersBillions > 0, bytesPerWeight > 0, contextLength > 0, batchSize > 0 else { return nil }
        let weightsGB = (parametersBillions * 1e9 * bytesPerWeight) / 1_073_741_824.0
        // 2 (K + V) * layers * kvHeads * headDim * seq * batch * bytes
        let kvBytes = 2.0 * Double(numLayers) * Double(kvHeads) * Double(headDim) * Double(contextLength) * Double(batchSize) * kvBytesPerElem
        let kvGB = kvBytes / 1_073_741_824.0
        let actGB = max(0.5, weightsGB * 0.12 + kvGB * 0.15)
        let totalInf = weightsGB + kvGB + actGB
        // QLoRA/LoRA: base weights + ~18% adapter/optimizer/activation buffer
        let loraGB = weightsGB + kvGB + max(2.0, parametersBillions * 0.28)
        // Full AdamW FP32 master + m + v + bf16 weights + grads ≈ 18 bytes/param
        let fullAdamGB = (parametersBillions * 1e9 * 18.0) / 1_073_741_824.0 + kvGB * 2.0

        return TransformerMemoryEstimate(
            weightsGB: weightsGB,
            kvCacheGB: kvGB,
            activationOverheadGB: actGB,
            totalInferenceGB: totalInf,
            loraTrainingGB: loraGB,
            fullAdamWTrainingGB: fullAdamGB
        )
    }

    // MARK: - Chinchilla / Training FLOPs & GPU-Hours Estimator (C ≈ 6 N D)

    public static func estimateTrainingCompute(parametersBillions: Double, tokensBillions: Double) -> ComputeFLOPsEstimate? {
        guard parametersBillions > 0, tokensBillions > 0 else { return nil }
        let flops = 6.0 * (parametersBillions * 1e9) * (tokensBillions * 1e9)
        // Peak BF16 dense TFLOP/s: H100 ~989, A100 ~312, L4 ~121
        let h100Eff = 989e12 * 0.40
        let a100Eff = 312e12 * 0.40
        let l4Eff = 121e12 * 0.35
        return ComputeFLOPsEstimate(
            totalFLOPs: flops,
            h100HoursAt40PctMFU: (flops / h100Eff) / 3600.0,
            a100HoursAt40PctMFU: (flops / a100Eff) / 3600.0,
            l4HoursAt35PctMFU: (flops / l4Eff) / 3600.0
        )
    }

    // MARK: - Deterministic Seeded Bootstrap 95% CI for Mean

    public static func bootstrapMeanCI95(_ values: [Double], resamples: Int = 2000, seed: UInt64 = 42) -> (mean: Double, ciLow: Double, ciHigh: Double)? {
        guard values.count >= 2 else { return nil }
        let n = values.count
        var rng = SplitMix64(state: seed)
        var means: [Double] = []
        means.reserveCapacity(resamples)
        for _ in 0..<resamples {
            var sum = 0.0
            for _ in 0..<n {
                let idx = Int(rng.next() % UInt64(n))
                sum += values[idx]
            }
            means.append(sum / Double(n))
        }
        means.sort()
        let lo = means[Int(0.025 * Double(means.count))]
        let hi = means[min(means.count - 1, Int(0.975 * Double(means.count)))]
        let obsMean = values.reduce(0, +) / Double(n)
        return (obsMean, lo, hi)
    }

    private struct SplitMix64 {
        var state: UInt64
        mutating func next() -> UInt64 {
            state &+= 0x9e3779b97f4a7c15
            var z = state
            z = (z ^ (z >> 30)) &* 0xbf58476d1ce4e5b9
            z = (z ^ (z >> 27)) &* 0x94d049bb133111eb
            return z ^ (z >> 31)
        }
    }
}
