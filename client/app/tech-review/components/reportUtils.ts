import { z } from "zod";

// 1. 定义新格式的Zod Schema
const ReviewItemSchema = z.object({
    rule_id: z.string().describe("规则ID（如BACKEND_DOC_001）"),
    rule_name: z.string().describe("规则名称（如检查文档修订历史）"),
    status: z.enum(["合规✅", "违规❌"]).describe("检查结果状态"),
    evidence: z.string().describe("检查依据/原文内容"),
    suggestion: z.string().describe("改进建议（N/A表示无）")
});

const ReviewReportSchema = z.object({
    score: z.number().describe("最终评分（后端原始评分，前端以calculateReportScore计算结果为准）"),
    review_count: z.number().describe("总检查项数量"),
    review_category: z.object({
        compliant: z.number().describe("合规项数量"),
        non_compliant: z.number().describe("违规项数量")
    }).describe("检查结果分类统计"),
    details: z.array(ReviewItemSchema).describe("所有检查项详情列表")
});

// 2. 生成TypeScript类型
export type ReviewItem = z.infer<typeof ReviewItemSchema>;
export type ReviewCategory = z.infer<typeof ReviewReportSchema>["review_category"];
export type ReviewReport = z.infer<typeof ReviewReportSchema>;

// 评分规则接口
export interface ScoreRules {
    baseScore: number; // 基础满分（固定为100分）
    nonCompliantDeduction: number; // 每个违规项的扣分数（固定为2分）
}

// 评分结果返回类型
export interface ScoreResult {
    score: number;
    scoreDetails: string[];
    rules: ScoreRules;
    stats: {
        totalItems: number;
        compliantCount: number;
        nonCompliantCount: number;
        acceptedNonCompliantCount: number;
        rejectedNonCompliantCount: number;
        unhandledNonCompliantCount: number;
    };
}

// 3. 固定默认评分规则
const DEFAULT_SCORE_RULES: ScoreRules = {
    baseScore: 100,
    nonCompliantDeduction: 2
};

// 计算审查报告的得分
// 逻辑：基础分100分，每个违规项扣2分，拒绝的违规项加回2分
export const calculateReportScore = (
    report: ReviewReport,
    feedbacks: Record<string, "accept" | "reject"> = {},
    customRules?: Partial<ScoreRules>
): ScoreResult => {
    // 合并规则
    const finalRules: ScoreRules = {
        ...DEFAULT_SCORE_RULES,
        ...(customRules || {})
    };
    const { baseScore, nonCompliantDeduction } = finalRules;

    // 核心统计数据
    const totalItems = report.review_count;
    const compliantCount = report.review_category.compliant;
    const nonCompliantCount = report.review_category.non_compliant;

    // 筛选所有违规项
    const allNonCompliantItems = report.details.filter(item => item.status === "违规❌");

    // 分类违规项
    let acceptedNonCompliantCount = 0;
    let rejectedNonCompliantCount = 0;
    let unhandledNonCompliantCount = 0;

    allNonCompliantItems.forEach(item => {
        const index = report.details.findIndex(d => d.rule_id === item.rule_id);
        const keyByIndex = `detail-${index}`;
        const keyByRuleId = `detail-${item.rule_id}`;

        const feedback = feedbacks[keyByIndex] || feedbacks[keyByRuleId];

        if (feedback === "reject") {
            rejectedNonCompliantCount++;
        } else if (feedback === "accept") {
            acceptedNonCompliantCount++;
        } else {
            // 无反馈的视为未处理
            unhandledNonCompliantCount++;
        }
    });

    // 计算最终得分：基础分 - 接受的违规项扣分 + 拒绝的违规项加分
    const totalViolationDeduction = nonCompliantCount * nonCompliantDeduction;
    const rejectedAddition = rejectedNonCompliantCount * nonCompliantDeduction;
    const finalScore = Math.max(baseScore - totalViolationDeduction + rejectedAddition, 0);

    // 构建评分明细
    const scoreDetails: string[] = [
        `基础分：${baseScore}分`,
        `总违规项${nonCompliantCount}个，每个扣${nonCompliantDeduction}分，应扣${totalViolationDeduction}分`,
        `已接受违规项${acceptedNonCompliantCount}个，扣${acceptedNonCompliantCount * nonCompliantDeduction}分`,
        `已拒绝违规项${rejectedNonCompliantCount}个，加${rejectedAddition}分`,
        `未处理违规项${unhandledNonCompliantCount}个，扣${unhandledNonCompliantCount * nonCompliantDeduction}分`,
    ];


    return {
        score: finalScore,
        scoreDetails,
        rules: finalRules,
        stats: {
            totalItems,
            compliantCount,
            nonCompliantCount,
            acceptedNonCompliantCount,
            rejectedNonCompliantCount,
            unhandledNonCompliantCount
        }
    };
};

export const validateReviewReport = (data: unknown) => {
    const result = ReviewReportSchema.safeParse(data);
    if (!result.success) {
        console.error("报告数据格式校验失败：", result.error.format());
    }
    return result;
};

export const filterValidReviewItems = (report: ReviewReport): ReviewItem[] => {
    return report.details.filter(item =>
        item.status === "合规✅" || item.status === "违规❌"
    );
};