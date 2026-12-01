
export type MySQLDataType =
  | "INT"
  | "BIGINT"
  | "SMALLINT"
  | "TINYINT"
  | "VARCHAR"
  | "CHAR"
  | "TEXT"
  | "MEDIUMTEXT"
  | "LONGTEXT"
  | "BOOLEAN"
  | "DECIMAL"
  | "FLOAT"
  | "DOUBLE"
  | "DATE"
  | "DATETIME"
  | "TIMESTAMP"
  | "TIME"
  | "JSON";

export interface ColumnDefinition {
  type: MySQLDataType;
  length?: number;
  precision?: number;
  scale?: number;

  nullable?: boolean;
  primaryKey?: boolean;
  autoIncrement?: boolean;
  unique?: boolean;
  index?: boolean;

  default?: string | number | boolean | null;
  defaultExpression?: "CURRENT_TIMESTAMP";
  onUpdateExpression?: "CURRENT_TIMESTAMP";

  references?: {
    table: string;
    column: string;
    onDelete?: "CASCADE" | "SET NULL" | "RESTRICT";
    onUpdate?: "CASCADE" | "SET NULL" | "RESTRICT";
  };
}

export type TableDefinition = Record<string, ColumnDefinition>;
export type SchemaDefinition = Record<string, TableDefinition>;

export const schema = {
  users: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    email: {
      type: "VARCHAR",
      length: 255,
      nullable: false,
      unique: true,
    },
    password_hash: {
      type: "TEXT",
      nullable: false,
    },
    email_verified: {
      type: "BOOLEAN",
      nullable: false,
      default: false,
    },
    status: {
      type: "VARCHAR",
      length: 100,
      nullable: false,
      default: "PENDING",
    },
    must_change_password: {
      type: "BOOLEAN",
      nullable: false,
      default: false,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
    updated_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
      onUpdateExpression: "CURRENT_TIMESTAMP",
    },
    token_version: {
      type: "INT",
      nullable: false,
      default: 0,
    },
  },

  roles: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    name: {
      type: "VARCHAR",
      length: 50,
      nullable: false,
      unique: true,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
  },

  permissions: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    name: {
      type: "VARCHAR",
      length: 100,
      nullable: false,
      unique: true,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
  },

  user_roles: {
    user_id: {
      type: "INT",
      nullable: false,
      primaryKey: true,
      references: {
        table: "users",
        column: "id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    role_id: {
      type: "INT",
      nullable: false,
      primaryKey: true,
      references: {
        table: "roles",
        column: "id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
  },

  role_permissions: {
    role_id: {
      type: "INT",
      nullable: false,
      primaryKey: true,
      references: {
        table: "roles",
        column: "id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    permission_id: {
      type: "INT",
      nullable: false,
      primaryKey: true,
      references: {
        table: "permissions",
        column: "id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
  },

  email_verifications: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    user_id: {
      type: "INT",
      nullable: false,
      references: {
        table: "users",
        column: "id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    code_hash: {
      type: "TEXT",
      nullable: false,
    },
    expires_at: {
      type: "DATETIME",
      nullable: false,
    },
    verified_at: {
      type: "DATETIME",
      nullable: true,
    },
    attempts: {
      type: "INT",
      nullable: false,
      default: 0,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
    used_at: {
      type: "DATETIME",
      nullable: true,
    },
  },

  password_resets: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    user_id: {
      type: "INT",
      nullable: false,
      references: {
        table: "users",
        column: "id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    code_hash: {
      type: "TEXT",
      nullable: false,
    },
    expires_at: {
      type: "DATETIME",
      nullable: false,
    },
    verified_at: {
      type: "DATETIME",
      nullable: true,
    },
    attempts: {
      type: "INT",
      nullable: false,
      default: 0,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
    used_at: {
      type: "DATETIME",
      nullable: true,
    },
  },

  refresh_tokens: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    jti: {
      type: "VARCHAR",
      length: 36,
      nullable: false,
      unique: true,
    },
    user_id: {
      type: "INT",
      nullable: false,
      references: {
        table: "users",
        column: "id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    token_hash: {
      type: "TEXT",
      nullable: false,
    },
    expires_at: {
      type: "DATETIME",
      nullable: false,
    },
    revoked_at: {
      type: "DATETIME",
      nullable: true,
    },
    replaced_by_token_id: {
      type: "INT",
      nullable: true,
      references: {
        table: "refresh_tokens",
        column: "id",
        onDelete: "SET NULL",
        onUpdate: "CASCADE",
      },
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
    last_used_at: {
      type: "DATETIME",
      nullable: true,
    },
  },

  departments: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    code: {
      type: "VARCHAR",
      length: 100,
      unique: true,
      nullable: false,
    },
    name: {
      type: "VARCHAR",
      length: 200,
      nullable: false,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
  },

  academic_years: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    department_id: {
      type: "INT",
      nullable: false,
      index: true,
      references: {
        table: "departments",
        column: "id",
        onDelete: "RESTRICT",
        onUpdate: "CASCADE",
      },
    },
    name: {
      type: "VARCHAR",
      length: 100,
      nullable: false,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
  },

  sections: {
    id: {
      type: "INT",
      autoIncrement: true,
      primaryKey: true,
    },
    academic_year_id: {
      type: "INT",
      nullable: false,
      index: true,
      references: {
        table: "academic_years",
        column: "id",
        onDelete: "RESTRICT",
        onUpdate: "CASCADE",
      },
    },
    name: {
      type: "VARCHAR",
      length: 100,
      nullable: false,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
    updated_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
      onUpdateExpression: "CURRENT_TIMESTAMP",
    },
  },

  student_profiles: {
    user_id: {
      type: "INT",
      primaryKey: true,
      nullable: false,
      references: {
        table: "users",
        column: "id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    mub_id: {
      type: "VARCHAR",
      length: 50,
      nullable: false,
      unique: true,
    },
    name: {
      type: "VARCHAR",
      length: 200,
      nullable: false,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
    updated_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
      onUpdateExpression: "CURRENT_TIMESTAMP",
    },
  },

  student_departments: {
    student_user_id: {
      type: "INT",
      primaryKey: true,
      nullable: false,
      references: {
        table: "student_profiles",
        column: "user_id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    department_id: {
      type: "INT",
      primaryKey: true,
      nullable: false,
      index: true,
      references: {
        table: "departments",
        column: "id",
        onDelete: "RESTRICT",
        onUpdate: "CASCADE",
      },
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
  },

  student_academic_years: {
    student_user_id: {
      type: "INT",
      primaryKey: true,
      nullable: false,
      references: {
        table: "student_profiles",
        column: "user_id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    academic_year_id: {
      type: "INT",
      primaryKey: true,
      nullable: false,
      index: true,
      references: {
        table: "academic_years",
        column: "id",
        onDelete: "RESTRICT",
        onUpdate: "CASCADE",
      },
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
  },

  student_sections: {
    student_user_id: {
      type: "INT",
      primaryKey: true,
      nullable: false,
      references: {
        table: "student_profiles",
        column: "user_id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    section_id: {
      type: "INT",
      primaryKey: true,
      nullable: false,
      index: true,
      references: {
        table: "sections",
        column: "id",
        onDelete: "RESTRICT",
        onUpdate: "CASCADE",
      },
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
  },

  student_branch_eligibilities: {
    student_user_id: {
      type: "INT",
      primaryKey: true,
      nullable: false,
      references: {
        table: "student_profiles",
        column: "user_id",
        onDelete: "CASCADE",
        onUpdate: "CASCADE",
      },
    },
    branch: {
      type: "VARCHAR",
      length: 2,
      primaryKey: true,
      nullable: false,
    },
    created_at: {
      type: "DATETIME",
      nullable: false,
      defaultExpression: "CURRENT_TIMESTAMP",
    },
  },
} satisfies SchemaDefinition;