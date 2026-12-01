BEGIN;
DO $$
DECLARE st uuid; account uuid; product uuid;
BEGIN
 INSERT INTO stores(name) VALUES('Home fixture') RETURNING id INTO st;
 INSERT INTO accounts DEFAULT VALUES RETURNING id INTO account;
 INSERT INTO memberships(store_id,account_id,role) VALUES(st,account,'admin');
 INSERT INTO products(store_id,name,category,published) VALUES(st,'Fixture','Test',true) RETURNING id INTO product;
 INSERT INTO home_featured(store_id,product_ids,updated_by) VALUES(st,ARRAY[product],account);
 BEGIN
  UPDATE home_featured SET product_ids=ARRAY[product,product,product,product,product] WHERE store_id=st;
  RAISE EXCEPTION 'Five featured products accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  UPDATE home_featured SET product_ids=ARRAY[product,NULL] WHERE store_id=st;
  RAISE EXCEPTION 'Empty featured slot accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 INSERT INTO product_views(store_id,product_id,day,visitor_hash) VALUES(st,product,current_date,repeat('a',64));
 BEGIN
  INSERT INTO product_views(store_id,product_id,day,visitor_hash) VALUES(st,product,current_date,repeat('a',64));
  RAISE EXCEPTION 'Same visitor counted twice in a day';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  INSERT INTO product_views(store_id,product_id,day,visitor_hash) VALUES(st,product,current_date,'192.168.0.1');
  RAISE EXCEPTION 'Raw address stored as a visitor hash';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
  INSERT INTO product_view_salts(store_id,day,salt) VALUES(st,current_date,'\x00'::bytea);
  RAISE EXCEPTION 'Short salt accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 DELETE FROM products WHERE id=product;
 IF EXISTS(SELECT 1 FROM product_views WHERE store_id=st) THEN RAISE EXCEPTION 'Views outlived their product'; END IF;
END $$;
ROLLBACK;
