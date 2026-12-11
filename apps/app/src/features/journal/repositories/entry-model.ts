import mongoose, { Schema, type Document } from "mongoose";

export interface IEntry extends Document {
  userId: string;
  date: string; // Format: YYYY-MM-DD
  title: string;
  contentHtml: string; // Encrypted text
  contentText: string; // Encrypted text
  contentJson: string; // Encrypted stringified JSON
  wordCount: number;
  mood: number | null; // Range: 1-5 or null
  /**
   * Owning notebook. Null only for legacy rows created before the Notebooks
   * feature — the notebooks service backfills these to the user's default
   * notebook on first bootstrap, so reads can treat it as always-set.
   */
  notebookId: string | null;
  /**
   * Monotonic optimistic-concurrency revision. Incremented on every write
   * (save or delete). Clients echo the revision their edit was based on so a
   * stale push is rejected instead of clobbering newer data. Legacy rows that
   * predate this field behave as revision 0.
   */
  rev: number;
  /**
   * Deletion tombstone. Non-null means the entry is deleted: it is excluded
   * from every read/export path and cannot be re-created by a stale queued
   * push. Kept for a retention window so other devices can observe the
   * deletion, then purged by maintenance.
   */
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const EntrySchema = new Schema<IEntry>(
  {
    userId: { type: String, required: true },
    date: { type: String, required: true },
    title: { type: String, default: "" },
    contentHtml: { type: String, default: "" },
    contentText: { type: String, default: "" },
    contentJson: { type: String, default: "" },
    wordCount: { type: Number, default: 0 },
    mood: {
      type: Number,
      min: 1,
      max: 5,
      default: null,
    },
    notebookId: { type: String, default: null },
    rev: { type: Number, default: 0, required: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Unique index to prevent duplicate entries per user per day. Also serves
// ascending reads (insights full-table scan, export) which sort by `date: 1`.
EntrySchema.index({ userId: 1, date: 1 }, { unique: true });

// Notebook-filtered timeline reads (entries page scoped to one notebook).
EntrySchema.index({ userId: 1, notebookId: 1, date: -1 });

// Tombstone retention sweep: find old deletions for one user.
EntrySchema.index({ userId: 1, deletedAt: 1, updatedAt: 1 });

export const EntryModel =
  mongoose.models.Entry || mongoose.model<IEntry>("Entry", EntrySchema);
