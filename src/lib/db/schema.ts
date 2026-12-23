import { bigint, boolean, integer, jsonb, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Figure, Shape } from "../bank/types";
import { EDUCATION_LEVELS, type EducationLevel } from "../labels";
import type { Biodata, Placement } from "../sscasn/schemas";
import type { Documents } from "../sscasn/documents";
import type { Finding } from "../sscasn/judge";
import type { Diagnosis } from "../practice/diagnosis-schema";

// Mirrors supabase/migrations, which is the source of truth.
export const civitas = pgSchema("civitas");
const at = (name: string) => timestamp(name, { withTimezone: true });

export const educationLevel = civitas.enum("education_level", EDUCATION_LEVELS);
export const packageCategory = civitas.enum("package_category", ["SKD", "SKB", "REMEDIAL"]);
export const subtest = civitas.enum("subtest", ["TWK", "TIU", "TKP", "SKB"]);
export const difficulty = civitas.enum("difficulty", ["EASY", "MEDIUM", "HOTS"]);
export const attemptStatus = civitas.enum("attempt_status", ["IN_PROGRESS", "SUBMITTED", "EXPIRED"]);

export const formations = civitas.table("formations", {
  id: uuid("id").primaryKey(), agencyName: text("agency_name").notNull(), positionTitle: text("position_title").notNull(), placementRegion: text("placement_region").notNull(),
  educationLevels: jsonb("education_levels").$type<EducationLevel[]>().notNull(), requiredMajors: jsonb("required_majors").$type<string[]>().notNull(),
  quotaCount: integer("quota_count").notNull(), historicalApplicants: integer("historical_applicants").notNull(),
  passingGradeTwk: integer("passing_grade_twk").notNull(), passingGradeTiu: integer("passing_grade_tiu").notNull(), passingGradeTkp: integer("passing_grade_tkp").notNull(),
});

export const profiles = civitas.table("profiles", {
  id: uuid("id").primaryKey(), email: text("email").notNull(), fullName: text("full_name").notNull(),
  educationLevel: educationLevel("education_level"), majorName: text("major_name"), targetProvince: text("target_province"), targetFormationId: uuid("target_formation_id"),
  isPro: boolean("is_pro").notNull().default(false), demoSeededAt: at("demo_seeded_at"), freeCheckUsedAt: at("free_check_used_at"), createdAt: at("created_at").notNull().defaultNow(),
});

export const examPackages = civitas.table("exam_packages", {
  id: uuid("id").primaryKey(), slug: text("slug").notNull(), title: text("title").notNull(), description: text("description").notNull(), category: packageCategory("category").notNull(),
  durationMinutes: integer("duration_minutes").notNull(), totalQuestions: integer("total_questions").notNull(), isFree: boolean("is_free").notNull(), isRanked: boolean("is_ranked").notNull(),
  passingGradeTwk: integer("passing_grade_twk"), passingGradeTiu: integer("passing_grade_tiu"), passingGradeTkp: integer("passing_grade_tkp"),
  /** Set for practice sets written by the AI, which are packages of the category REMEDIAL. */
  drillSubtest: subtest("drill_subtest"), drillTopic: text("drill_topic"), createdAt: at("created_at").notNull().defaultNow(),
});

export const questions = civitas.table("questions", {
  id: uuid("id").primaryKey(), packageId: uuid("package_id").notNull(), subtest: subtest("subtest").notNull(), topicTag: text("topic_tag").notNull(), difficulty: difficulty("difficulty").notNull(),
  questionText: text("question_text").notNull(), figure: jsonb("figure").$type<Figure>(), explanation: text("explanation").notNull(), orderNumber: integer("order_number").notNull(),
});

export const questionOptions = civitas.table("question_options", {
  id: uuid("id").primaryKey(), questionId: uuid("question_id").notNull(), optionLabel: text("option_label").notNull(), optionText: text("option_text").notNull(),
  figure: jsonb("figure").$type<Shape[]>(), scoreValue: integer("score_value").notNull(),
});

export const examAttempts = civitas.table("exam_attempts", {
  id: uuid("id").primaryKey().defaultRandom(), userId: uuid("user_id").notNull(), packageId: uuid("package_id").notNull(), formationId: uuid("formation_id"),
  status: attemptStatus("status").notNull().default("IN_PROGRESS"), startedAt: at("started_at").notNull().defaultNow(), expiresAt: at("expires_at").notNull(), submittedAt: at("submitted_at"),
  scoreTwk: integer("score_twk").notNull().default(0), scoreTiu: integer("score_tiu").notNull().default(0), scoreTkp: integer("score_tkp").notNull().default(0), scoreSkb: integer("score_skb").notNull().default(0),
  // Computed by PostgreSQL. Drizzle leaves generated columns out of inserts.
  totalScore: integer("total_score").generatedAlwaysAs(sql`score_twk + score_tiu + score_tkp + score_skb`),
  isPassedPg: boolean("is_passed_pg"), tabSwitchCount: integer("tab_switch_count").notNull().default(0), aiDiagnostic: jsonb("ai_diagnostic").$type<Diagnosis>(),
  /** The login session of a demo visitor. Null for everyone else. */
  sessionKey: text("session_key"),
});

export const attemptAnswers = civitas.table("attempt_answers", {
  id: uuid("id").primaryKey().defaultRandom(), attemptId: uuid("attempt_id").notNull(), questionId: uuid("question_id").notNull(), selectedOptionId: uuid("selected_option_id"),
  isFlagged: boolean("is_flagged").notNull().default(false), timeSpentSeconds: integer("time_spent_seconds").notNull().default(0), answeredAt: at("answered_at").notNull().defaultNow(),
});

export const sscasnSimulations = civitas.table("sscasn_simulations", {
  id: uuid("id").primaryKey().defaultRandom(), userId: uuid("user_id").notNull(), formationId: uuid("formation_id").notNull(), documents: jsonb("documents").$type<Documents>().notNull().default({}),
  verdict: civitas.enum("verdict", ["MS", "TMS"])("verdict"), auditNotes: jsonb("audit_notes").$type<Finding[]>().notNull().default([]),
  biodata: jsonb("biodata").$type<Partial<Biodata>>().notNull().default({}), placement: jsonb("placement").$type<Placement>(),
  sessionKey: text("session_key"), checkedBy: text("checked_by").$type<"AI" | "SELF">(), checkedAt: at("checked_at"), updatedAt: at("updated_at").notNull().defaultNow(), createdAt: at("created_at").notNull().defaultNow(),
});

export const payments = civitas.table("payments", {
  id: uuid("id").primaryKey().defaultRandom(), userId: uuid("user_id").notNull(), midtransOrderId: text("midtrans_order_id").notNull(),
  // Whole rupiah.
  amountIdr: bigint("amount_idr", { mode: "bigint" }).notNull(), status: civitas.enum("payment_status", ["PENDING", "SETTLEMENT", "EXPIRED", "CANCELLED", "REFUNDED"])("status").notNull().default("PENDING"),
  sessionKey: text("session_key"), snapToken: text("snap_token"), expiresAt: at("expires_at").notNull(), paymentType: text("payment_type"), paidAt: at("paid_at"), createdAt: at("created_at").notNull().defaultNow(),
});

export const mistakeRetries = civitas.table("mistake_retries", {
  id: uuid("id").primaryKey().defaultRandom(), userId: uuid("user_id").notNull(), questionId: uuid("question_id").notNull(), optionId: uuid("option_id").notNull(),
  sessionKey: text("session_key"), tries: integer("tries").notNull().default(1), answeredAt: at("answered_at").notNull().defaultNow(),
});
