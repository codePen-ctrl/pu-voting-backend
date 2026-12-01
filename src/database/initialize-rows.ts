import { addRows } from "../crud/addRoles";

const rows = [
  {
    table: "roles",
    data: [
      { id: 1, name: "admin" },
      { id: 2, name: "student" },
    ],
  },
];

export async function InitializeRows(): Promise<void> {
  try {
    for (const row of rows) {
      const insertedCount = await addRows(row);

      console.log(
        `${row.table}: ${insertedCount} new row(s) inserted.`,
      );
    }
  } catch (error: unknown) {
    console.error("Failed to initialize rows:", error);
    throw error;
  }
}