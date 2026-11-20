-- 只在本项目的新 PostgreSQL volume 首次初始化时执行。
-- 集成测试可清空 gacha_test.public，不能指向 gacha_demo 或其他数据库。
CREATE DATABASE gacha_test;
