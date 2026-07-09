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
const TABLE_NAME = "scraper_01_permits";
const PRIMARY_KEY_COL = "permit_id"; // orange county doesnt have permit_id
const JSON_DATA_COL = "permit_data";
const HASH_DESTINATION_COL = "data_hash"; // The column where the hash will be saved
const BATCH_SIZE = 100; // Number of records to fetch/process per batch

async function processBatch(records) {
  let successCount = 0;
  let errorCount = 0;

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
    const hash = crypto.createHash("sha256").update(stableString).digest("hex");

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
      errorCount++;
    } else {
      console.log(`✅ Successfully updated ${primaryKey} with hash: ${hash}`);
      successCount++;
    }
  }

  return { successCount, errorCount };
}

async function hashAndSyncData() {
  try {
    console.log(`Fetching records from table: ${TABLE_NAME}...`);

    let from = 0;
    let totalProcessed = 0;
    let totalSuccess = 0;
    let totalErrors = 0;
    let batchNumber = 1;

    while (true) {
      const to = from + BATCH_SIZE - 1;

      console.log(
        `\n--- Fetching batch ${batchNumber} (records ${from}-${to}) ---`,
      );

      // 2. Fetch a page of records from Supabase
      const { data: records, error: fetchError } = await supabase
        .from(TABLE_NAME)
        .select(`${PRIMARY_KEY_COL}, ${JSON_DATA_COL}`)
        // .is(HASH_DESTINATION_COL, null) // only for nulls
        .range(from, to);

      if (fetchError) throw fetchError;

      if (!records || records.length === 0) {
        if (totalProcessed === 0) {
          console.log("No records found.");
        }
        break;
      }

      console.log(
        `Fetched ${records.length} records. Processing batch ${batchNumber}...`,
      );

      // 3. Process this batch (stabilize, hash, update)
      const { successCount, errorCount } = await processBatch(records);

      totalProcessed += records.length;
      totalSuccess += successCount;
      totalErrors += errorCount;

      console.log(
        `Batch ${batchNumber} complete: ${successCount} succeeded, ${errorCount} failed.`,
      );

      // If we got fewer records than the batch size, we've reached the end
      if (records.length < BATCH_SIZE) {
        break;
      }

      from += BATCH_SIZE;
      batchNumber++;
    }

    console.log(
      `\nFinished processing all records. Total: ${totalProcessed} | Success: ${totalSuccess} | Errors: ${totalErrors}`,
    );
  } catch (err) {
    console.error("An error occurred during execution:", err);
  }
}

// Execute the function
hashAndSyncData();
