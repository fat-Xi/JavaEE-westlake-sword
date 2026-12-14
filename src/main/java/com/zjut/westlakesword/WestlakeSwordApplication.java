package com.zjut.westlakesword;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class WestlakeSwordApplication {

  public static void main(String[] args) {
    SpringApplication.run(WestlakeSwordApplication.class, args);
  }
}
