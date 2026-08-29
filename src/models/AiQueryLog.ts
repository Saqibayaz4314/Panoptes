import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";

/**
 * Lightweight log of AI assistant queries — kept for review/debugging only.
 * Writes are fire-and-forget: a failed log write must never break a query.
 */
const aiQueryLogSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    question: { type: String, required: true, trim: true, maxlength: 2000 },
    /** Truncated plain-text preview of the generated answer. */
    answerPreview: { type: String, default: "", maxlength: 500 },
    /** LLM model id that produced the answer. */
    model: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

aiQueryLogSchema.index({ userId: 1, createdAt: -1 });

export type AiQueryLogDoc = InferSchemaType<typeof aiQueryLogSchema>;
export type AiQueryLogHydrated = HydratedDocument<AiQueryLogDoc>;

const AiQueryLog =
  mongoose.models.AiQueryLog ??
  mongoose.model<AiQueryLogDoc>("AiQueryLog", aiQueryLogSchema);

export default AiQueryLog as mongoose.Model<AiQueryLogDoc>;
