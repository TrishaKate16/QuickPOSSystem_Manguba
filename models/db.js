
      /*
    MIT License
    
    Copyright (c) 2025 Christian I. Cabrera || XianFire Framework
    Mindoro State University - Philippines

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
    */
    
import { Sequelize } from "sequelize";

const mysqlUrlValue = process.env.MYSQL_URL || process.env.DATABASE_URL;
let mysqlUrl;
if (mysqlUrlValue) {
  try {
    mysqlUrl = new URL(mysqlUrlValue);
    if (!["mysql:", "mysql2:"].includes(mysqlUrl.protocol)) {
      throw new Error("Unsupported database URL scheme");
    }
  } catch {
    throw new Error("MYSQL_URL or DATABASE_URL must be a valid MySQL connection URL");
  }
}

export const databaseConfig = {
  database: process.env.DB_NAME || process.env.MYSQLDATABASE ||
    (mysqlUrl ? decodeURIComponent(mysqlUrl.pathname.slice(1)) : undefined),
  username: process.env.DB_USER || process.env.MYSQLUSER ||
    (mysqlUrl ? decodeURIComponent(mysqlUrl.username) : undefined),
  password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD ||
    (mysqlUrl ? decodeURIComponent(mysqlUrl.password) : undefined),
  host: process.env.DB_HOST || process.env.MYSQLHOST || mysqlUrl?.hostname,
  port: Number(process.env.DB_PORT || process.env.MYSQLPORT || mysqlUrl?.port || 3306),
};

if (process.env.NODE_ENV === "production" && !databaseConfig.host) {
  throw new Error(
    "Database host is not configured. Link Railway MySQL variables (MYSQLHOST or MYSQL_URL) to this service."
  );
}

export const sequelize = new Sequelize(
  databaseConfig.database || "quickpos_db",
  databaseConfig.username || "root",
  databaseConfig.password || "",
  {
    host: databaseConfig.host || "localhost",
    port: databaseConfig.port,
    dialect: "mysql",
    logging: process.env.DB_LOGGING === "true" ? console.log : false,
    define: {
      underscored: false,
      freezeTableName: false,
    },
  }
);