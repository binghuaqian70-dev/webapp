#!/bin/bash
PRODUCT="1452503-1"
OUTPUT_FILE="1452503-1_商家详细报告.txt"

echo "商品名称：$PRODUCT" > "$OUTPUT_FILE"
echo "查询时间：$(date '+%Y-%m-%d %H:%M:%S')" >> "$OUTPUT_FILE"
echo "" >> "$OUTPUT_FILE"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" >> "$OUTPUT_FILE"
echo "商家详细信息（价格和库存）" >> "$OUTPUT_FILE"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" >> "$OUTPUT_FILE"
echo "" >> "$OUTPUT_FILE"

# 执行查询并格式化输出
npx wrangler d1 execute webapp-csv-import-production --remote \
  --command="SELECT company_name, price, stock FROM products WHERE name = '$PRODUCT' ORDER BY company_name, price;" \
  2>/dev/null | \
  grep -A 1000 '"results":' | \
  grep -E '(company_name|price|stock)' | \
  sed 's/.*"company_name": "\(.*\)".*/\n商家：\1/' | \
  sed 's/.*"price": \(.*\),/  价格：¥\1/' | \
  sed 's/.*"stock": \(.*\)/  库存：\1/' >> "$OUTPUT_FILE"

echo "" >> "$OUTPUT_FILE"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" >> "$OUTPUT_FILE"

# 统计信息
TOTAL_SUPPLIERS=$(npx wrangler d1 execute webapp-csv-import-production --remote \
  --command="SELECT COUNT(DISTINCT company_name) FROM products WHERE name = '$PRODUCT';" \
  2>/dev/null | grep -oE '[0-9]+' | head -1)

TOTAL_RECORDS=$(npx wrangler d1 execute webapp-csv-import-production --remote \
  --command="SELECT COUNT(*) FROM products WHERE name = '$PRODUCT';" \
  2>/dev/null | grep -oE '[0-9]+' | head -1)

echo "📊 统计信息：" >> "$OUTPUT_FILE"
echo "   商家总数：$TOTAL_SUPPLIERS 家" >> "$OUTPUT_FILE"
echo "   记录总数：$TOTAL_RECORDS 条" >> "$OUTPUT_FILE"
echo "" >> "$OUTPUT_FILE"

cat "$OUTPUT_FILE"
echo ""
echo "✅ 报告已保存到: $OUTPUT_FILE"
