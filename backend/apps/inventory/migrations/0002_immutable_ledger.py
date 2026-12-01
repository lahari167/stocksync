from django.db import migrations

# Block UPDATE and DELETE on the stock ledger at the database level so the
# history stays trustworthy even for raw SQL or admin access. TRUNCATE (used
# only by test teardown) is unaffected.
SQL = """
CREATE OR REPLACE FUNCTION stocksync_reject_mutation() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER inventory_movement_immutable
BEFORE UPDATE OR DELETE ON inventory_inventorymovement
FOR EACH ROW EXECUTE FUNCTION stocksync_reject_mutation();
"""

REVERSE = """
DROP TRIGGER IF EXISTS inventory_movement_immutable ON inventory_inventorymovement;
"""


class Migration(migrations.Migration):
    dependencies = [("inventory", "0001_initial")]
    operations = [migrations.RunSQL(SQL, REVERSE)]
