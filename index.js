require("dotenv").config();
const { createClient } = require("@supabase/supabase-js");
const stringify = require("json-stable-stringify");
const crypto = require("crypto"); // Built-in Node.js module for hashing

// 1. Initialize Supabase client using environment variables
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("Missing Supabase credentials in .env file");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

// Configuration variables (Change these to match your actual database schema)
const TABLE_NAME = "scraper_10_permits";
const PRIMARY_KEY_COL = "permit_id";
const JSON_DATA_COL = "permit_data";
const HASH_DESTINATION_COL = "data_hash"; // The column where the hash will be saved

async function hashAndSyncData() {
  try {
    console.log(`Fetching records from table: ${TABLE_NAME}...`);

    // 2. Fetch the records from Supabase
    // Note: If you have thousands of records, you should use pagination (.range())
    const { data: records, error: fetchError } = await supabase
      .from(TABLE_NAME)
      .select(`${PRIMARY_KEY_COL}, ${JSON_DATA_COL}`);

    if (fetchError) throw fetchError;
    if (!records || records.length === 0) {
      console.log("No records found.");
      return;
    }

    console.log(`Found ${records.length} records. Processing...`);

    // 3. Loop through each record, stabilize, hash, and update
    for (const record of records) {
      const primaryKey = record[PRIMARY_KEY_COL];
      const jsonData = record[JSON_DATA_COL];

      if (!jsonData) {
        console.log(`Skipping ${primaryKey}: No JSON data found.`);
        continue;
      }

      // A. Stabilize the JSON (Orders keys deterministically so the hash doesn't change on arbitrary key sorting)
      const stableString = stringify(jsonData);

      // B. Create a SHA-256 hash of the stable string
      const hash = crypto
        .createHash("sha256")
        .update(stableString)
        .digest("hex");

      // C. Send the hashed string back to Supabase using the Primary Key
      const { error: updateError } = await supabase
        .from(TABLE_NAME)
        .update({ [HASH_DESTINATION_COL]: hash })
        .eq(PRIMARY_KEY_COL, primaryKey);

      if (updateError) {
        console.error(
          `❌ Error updating record ${primaryKey}:`,
          updateError.message,
        );
      } else {
        console.log(`✅ Successfully updated ${primaryKey} with hash: ${hash}`);
      }
    }

    console.log("Finished processing all records.");
  } catch (err) {
    console.error("An error occurred during execution:", err);
  }
}

// Execute the function
hashAndSyncData();
