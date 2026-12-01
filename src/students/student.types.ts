
export interface StudentImportRow {
    id: string;
    name: string;
    email: string;
}

export interface BulkImportStudentsInput {
    departmentIds: number[];
    academicYearIds?: number[];
    sectionIds?: number[];
    students: StudentImportRow[];
}

export interface ImportedStudentCredential {
    id: string;
    name: string;
    email: string;
    temp_password: string;
}
